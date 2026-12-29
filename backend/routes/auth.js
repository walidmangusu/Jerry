// ── routes/auth.js ─────────────────────────────────────────────────────────
//
//  POST /api/auth/register    — create account + send OTP
//  POST /api/auth/verify-otp  — verify email code
//  POST /api/auth/login       — login, get JWT
//  GET  /api/auth/me          — get current user (protected)
//  POST /api/auth/resend-otp  — resend verification code
//
// ──────────────────────────────────────────────────────────────────────────

import { Router }   from "express";
import validator    from "validator";
import { hashOtp, safeEqual, MAX_OTP_ATTEMPTS } from "../security.js";
const OTP_SECRET = () => process.env.ADMIN_MASTER_SECRET || process.env.JWT_SECRET;
import {
  hashPassword, checkPassword,
  generateOTP,  otpExpiresAt,
  generateAdminKey, hashAdminKey, checkAdminKey,
  signToken, hashToken, revokeToken,
  requireAuth,
}                   from "../auth.js";
import {
  userQueries,
  otpQueries,
  sessionQueries,
  default as db,
}                   from "../db.js";
import {
  sendOTPEmail,
  sendWelcomeEmail,
}                   from "../email.js";

const router = Router();

// ── Helpers ────────────────────────────────────────────────────────────────

function isEVM(addr) { return /^0x[a-fA-F0-9]{40}$/.test(addr); }
function isSol(addr) { return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr); }

function sendError(res, status, message) {
  return res.status(status).json({ ok: false, error: message });
}

function sendOK(res, data = {}) {
  return res.json({ ok: true, ...data });
}

// ── POST /api/auth/register ────────────────────────────────────────────────
router.post("/register", async (req, res) => {
  try {
    const {
      firstName, lastName = "",
      email, phone,
      password, walletAddress, walletType = "evm",
      role = "individual",
    } = req.body;

    // ── Validate required fields ───────────────────────────────────────
    if (!firstName?.trim())
      return sendError(res, 400, "First name is required");

    if (!validator.isEmail(email || ""))
      return sendError(res, 400, "Valid email address required");

    if (!phone?.trim() || phone.trim().length < 7)
      return sendError(res, 400, "Valid phone number required");

    if (!password || password.length < 8)
      return sendError(res, 400, "Password must be at least 8 characters");

    if (!["individual", "admin"].includes(role))
      return sendError(res, 400, "Role must be individual or admin");

    // ── Validate wallet ────────────────────────────────────────────────
    if (walletType === "evm" && !isEVM(walletAddress))
      return sendError(res, 400, "Invalid EVM wallet address");

    if (walletType === "sol" && !isSol(walletAddress))
      return sendError(res, 400, "Invalid Solana wallet address");

    // ── Check if email already exists ──────────────────────────────────
    const existing = userQueries.exists.get(email.toLowerCase());
    if (existing)
      return sendError(res, 409, "An account with this email already exists");

    // ── Hash password ──────────────────────────────────────────────────
    const passwordHash = await hashPassword(password);

    // ── Generate admin key if needed ───────────────────────────────────
    let plainAdminKey = null;
    let adminKeyHash  = null;
    if (role === "admin") {
      plainAdminKey = generateAdminKey();
      adminKeyHash  = await hashAdminKey(plainAdminKey);
    }

    // ── Save user (unverified) ─────────────────────────────────────────
    const result = userQueries.create.run({
      firstName:     firstName.trim(),
      lastName:      lastName.trim(),
      email:         email.toLowerCase().trim(),
      phone:         phone.trim(),
      passwordHash,
      walletAddress: walletAddress.trim(),
      walletType,
      role,
      adminKey:      adminKeyHash,
    });

    const userId = result.lastInsertRowid;

    // ── Generate + save OTP ────────────────────────────────────────────
    const otpCode = generateOTP();
    otpQueries.create.run({
      email:     email.toLowerCase(),
      code:      hashOtp(email, otpCode, OTP_SECRET()),
      expiresAt: otpExpiresAt(10), // 10 minutes
    });

    // ── Send OTP email ─────────────────────────────────────────────────
    try {
      await sendOTPEmail(email, firstName, otpCode);
    } catch (emailErr) {
      console.error("Email send failed:", emailErr.message);
      // Don't block registration if email fails in dev
      if (process.env.NODE_ENV === "production") {
        return sendError(res, 500, "Failed to send verification email. Try again.");
      }
      console.log(`[DEV] OTP for ${email}: ${otpCode}`);
    }

    sendOK(res, {
      message:      "Account created! Check your email for the verification code.",
      userId,
      email:        email.toLowerCase(),
      role,
      // Admin key is returned ONCE here (only its bcrypt hash is stored) — user must save it.
      ...(role === "admin" ? { adminKey: plainAdminKey } : {}),
    });

  } catch (err) {
    console.error("Register error:", err);
    sendError(res, 500, "Registration failed. Please try again.");
  }
});

// ── POST /api/auth/verify-otp ──────────────────────────────────────────────
router.post("/verify-otp", async (req, res) => {
  try {
    const { email, code } = req.body;

    if (!email || !code)
      return sendError(res, 400, "Email and code are required");

    // ── Find valid OTP ─────────────────────────────────────────────────
    const otp = otpQueries.findLatest.get(email.toLowerCase());

    if (!otp)
      return sendError(res, 400, "Code expired or not found. Request a new one.");

    if (otp.attempts >= MAX_OTP_ATTEMPTS) {
      otpQueries.markUsed.run(otp.id);
      return sendError(res, 429, "Too many wrong attempts. Request a new code.");
    }
    if (!safeEqual(otp.code, hashOtp(email, code.toString(), OTP_SECRET()))) {
      otpQueries.addAttempt.run(otp.id);
      return sendError(res, 400, "Incorrect code. Check your email and try again.");
    }

    // ── Mark OTP as used ───────────────────────────────────────────────
    otpQueries.markUsed.run(otp.id);

    // ── Mark user as verified ──────────────────────────────────────────
    userQueries.verify.run(email.toLowerCase());

    // ── Fetch user ─────────────────────────────────────────────────────
    const user = userQueries.findByEmail.get(email.toLowerCase());

    // ── Send welcome email ─────────────────────────────────────────────
    try {
      await sendWelcomeEmail(user.email, user.first_name, user.role);
    } catch {
      // Non-blocking
    }

    // ── Issue JWT ──────────────────────────────────────────────────────
    const token = signToken({
      id:    user.id,
      email: user.email,
      role:  user.role,
    });

    // Log session
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);
    sessionQueries.create.run({
      userId:    user.id,
      tokenHash: hashToken(token),
      expiresAt: expiresAt.toISOString().replace("T", " ").slice(0, 19),
    });

    userQueries.updateLastLogin.run(user.id);

    sendOK(res, {
      message: "Email verified! Welcome to Jerry Bot.",
      token,
      user: {
        id:            user.id,
        firstName:     user.first_name,
        lastName:      user.last_name,
        email:         user.email,
        role:          user.role,
        walletAddress: user.wallet_address,
        walletType:    user.wallet_type,
      },
    });

  } catch (err) {
    console.error("Verify OTP error:", err);
    sendError(res, 500, "Verification failed. Try again.");
  }
});

// ── POST /api/auth/resend-otp ──────────────────────────────────────────────
router.post("/resend-otp", async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return sendError(res, 400, "Email required");

    const user = userQueries.findByEmail.get(email.toLowerCase());
    if (!user) return sendError(res, 404, "Account not found");
    if (user.is_verified) return sendError(res, 400, "Account already verified");

    const otpCode = generateOTP();
    otpQueries.create.run({
      email:     email.toLowerCase(),
      code:      hashOtp(email, otpCode, OTP_SECRET()),
      expiresAt: otpExpiresAt(10),
    });

    try {
      await sendOTPEmail(email, user.first_name, otpCode);
    } catch {
      if (process.env.NODE_ENV !== "production") {
        console.log(`[DEV] Resent OTP for ${email}: ${otpCode}`);
      }
    }

    sendOK(res, { message: "New verification code sent!" });

  } catch (err) {
    console.error("Resend OTP error:", err);
    sendError(res, 500, "Failed to resend code.");
  }
});

// ── POST /api/auth/login ───────────────────────────────────────────────────
router.post("/login", async (req, res) => {
  try {
    const { email, password, role, adminKey } = req.body;

    if (!email || !password)
      return sendError(res, 400, "Email and password required");

    // ── Find user ──────────────────────────────────────────────────────
    const user = userQueries.findByEmail.get(email.toLowerCase());

    if (!user)
      return sendError(res, 401, "Invalid email or password");

    if (!user.is_verified)
      return sendError(res, 403, "Please verify your email first");

    // ── Check password ─────────────────────────────────────────────────
    const passwordOK = await checkPassword(password, user.password_hash);
    if (!passwordOK)
      return sendError(res, 401, "Invalid email or password");

    // ── Role check ─────────────────────────────────────────────────────
    if (role && role !== user.role)
      return sendError(res, 403, `This account is registered as ${user.role}, not ${role}`);

    // ── Admin key check ────────────────────────────────────────────────
    if (user.role === "admin") {
      if (!adminKey)
        return sendError(res, 400, "Admin key required");

      const adminKeyOK = await checkAdminKey(adminKey, user.admin_key);
      if (!adminKeyOK)
        return sendError(res, 401, "Invalid admin key");
    }

    // ── Issue JWT ──────────────────────────────────────────────────────
    const token = signToken({
      id:    user.id,
      email: user.email,
      role:  user.role,
    });

    userQueries.updateLastLogin.run(user.id);

    sendOK(res, {
      message: `Welcome back, ${user.first_name}!`,
      token,
      user: {
        id:            user.id,
        firstName:     user.first_name,
        lastName:      user.last_name,
        email:         user.email,
        role:          user.role,
        walletAddress: user.wallet_address,
        walletType:    user.wallet_type,
      },
    });

  } catch (err) {
    console.error("Login error:", err);
    sendError(res, 500, "Login failed. Try again.");
  }
});

// ── GET /api/auth/me ───────────────────────────────────────────────────────
router.get("/me", requireAuth, (req, res) => {
  const user = userQueries.findById.get(req.user.id);
  if (!user) return sendError(res, 404, "User not found");

  sendOK(res, {
    user: {
      id:            user.id,
      firstName:     user.first_name,
      lastName:      user.last_name,
      email:         user.email,
      phone:         user.phone,
      role:          user.role,
      walletAddress: user.wallet_address,
      walletType:    user.wallet_type,
      createdAt:     user.created_at,
      lastLogin:     user.last_login,
    },
  });
});

// ── POST /api/auth/logout — revoke current token ───────────────────────────
router.post("/logout", requireAuth, (req, res) => {
  revokeToken(req.user);
  sendOK(res, { message: "Logged out." });
});

// ── POST /api/auth/refresh — rotate token (old one is revoked) ─────────────
router.post("/refresh", requireAuth, (req, res) => {
  const user = userQueries.findById.get(req.user.id);
  if (!user) return sendError(res, 404, "User not found");
  revokeToken(req.user);
  sendOK(res, { token: signToken({ id: user.id, email: user.email, role: user.role }) });
});

// ── GET /api/auth/export — download everything we hold about you ───────────
router.get("/export", requireAuth, (req, res) => {
  const u = userQueries.findById.get(req.user.id);
  if (!u) return sendError(res, 404, "User not found");
  const { password_hash, admin_key, ...safe } = u;
  res.setHeader("Content-Disposition", "attachment; filename=jerry-my-data.json");
  sendOK(res, { data: safe });
});

// ── DELETE /api/auth/account — permanent deletion (password required) ──────
router.delete("/account", requireAuth, async (req, res) => {
  try {
    const { password } = req.body || {};
    const user = userQueries.findById.get(req.user.id);
    if (!user) return sendError(res, 404, "User not found");
    if (!password || !(await checkPassword(password, user.password_hash)))
      return sendError(res, 401, "Password incorrect");
    db.transaction(() => {
      sessionQueries.deleteByUser.run(user.id);
      otpQueries.deleteByEmail.run(user.email);
      userQueries.deleteById.run(user.id);
    })();
    revokeToken(req.user);
    sendOK(res, { message: "Your account and data were deleted." });
  } catch (err) { console.error("Delete account error:", err.message); sendError(res, 500, "Deletion failed."); }
});

export default router;
