// ── auth.js ────────────────────────────────────────────────────────────────
//
//  JWT token generation + verification
//  Admin key generation + hashing
//
// ──────────────────────────────────────────────────────────────────────────

import jwt    from "jsonwebtoken";
import bcrypt from "bcryptjs";
import crypto from "crypto";

import { requireStrongSecret, newJti } from "./security.js";
import { revokeQueries } from "./db.js";

const JWT_SECRET  = requireStrongSecret("JWT_SECRET", process.env.JWT_SECRET, 32);
const JWT_EXPIRES = process.env.JWT_EXPIRES_IN || "1h";   // short-lived; use /refresh

// ── JWT ────────────────────────────────────────────────────────────────────

export function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES, jwtid: newJti(), algorithm: "HS256" });
}

export function verifyToken(token) {
  try {
    const p = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
    return revokeQueries.isRevoked.get(p.jti) ? null : p;
  } catch {
    return null;
  }
}

// ── Password ───────────────────────────────────────────────────────────────

export async function hashPassword(plain) {
  return bcrypt.hash(plain, 12);
}

export async function checkPassword(plain, hashed) {
  return bcrypt.compare(plain, hashed);
}

// ── OTP ────────────────────────────────────────────────────────────────────

export function generateOTP() {
  // 6-digit numeric code
  return crypto.randomInt(100000, 999999).toString();
}

export function revokeToken(payload) { if (payload?.jti) revokeQueries.revoke.run(payload.jti, payload.exp || 0); }

export function otpExpiresAt(minutes = 10) {
  const d = new Date();
  d.setMinutes(d.getMinutes() + minutes);
  return d.toISOString().replace("T", " ").slice(0, 19); // SQLite datetime format
}

// ── Admin key ──────────────────────────────────────────────────────────────

export function generateAdminKey() {
  // 8-digit numeric key — shown once to user
  return crypto.randomInt(10000000, 99999999).toString();
}

export async function hashAdminKey(key) {
  return bcrypt.hash(key, 10);
}

export async function checkAdminKey(plain, hashed) {
  return bcrypt.compare(plain, hashed);
}

// ── Token hash (for session log) ──────────────────────────────────────────

export function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// ── Auth middleware ────────────────────────────────────────────────────────

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token  = header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ ok: false, error: "No token provided" });
  }

  const payload = verifyToken(token);
  if (!payload) {
    return res.status(401).json({ ok: false, error: "Invalid or expired token" });
  }

  req.user = payload;
  next();
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") {
    return res.status(403).json({ ok: false, error: "Admin access required" });
  }
  next();
}
