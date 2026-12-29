// ── email.js ───────────────────────────────────────────────────────────────
//
//  Nodemailer email sender
//  Templates:
//    - OTP verification email
//    - Welcome email (post-verification)
//
// ──────────────────────────────────────────────────────────────────────────

import nodemailer from "nodemailer";

// ── Transporter ────────────────────────────────────────────────────────────
const transporter = nodemailer.createTransport({
  host:   process.env.SMTP_HOST || "smtp.gmail.com",
  port:   parseInt(process.env.SMTP_PORT) || 587,
  secure: false, // TLS
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

// ── Verify connection on startup ───────────────────────────────────────────
transporter.verify().then(() => {
  console.log("✅ Email transporter ready");
}).catch((err) => {
  console.warn("⚠️  Email transporter error:", err.message);
  console.warn("   Check SMTP_USER and SMTP_PASS in your .env");
});

// ── OTP email template ─────────────────────────────────────────────────────
function otpEmailHTML(code, name) {
  return `
<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<style>
  body { background: #080a0f; margin: 0; padding: 0; font-family: 'Courier New', monospace; }
  .wrap { max-width: 520px; margin: 40px auto; background: #111827;
          border: 1px solid #1f2937; border-radius: 12px; overflow: hidden; }
  .header { background: #0d1117; padding: 32px; text-align: center;
            border-bottom: 1px solid #1f2937; }
  .logo   { font-size: 2.5rem; font-weight: 900; color: #00ff88;
            letter-spacing: 0.1em; font-family: serif; }
  .sub    { color: #6b7280; font-size: 0.7rem; letter-spacing: 0.3em;
            text-transform: uppercase; margin-top: 4px; }
  .body   { padding: 36px 32px; }
  .hi     { color: #e5e7eb; font-size: 1rem; margin-bottom: 16px; }
  .msg    { color: #9ca3af; font-size: 0.85rem; line-height: 1.7; margin-bottom: 28px; }
  .code-box { background: #0d1117; border: 1px solid #00ff88;
              border-radius: 10px; padding: 24px; text-align: center;
              margin-bottom: 28px; }
  .code   { font-size: 3rem; font-weight: 900; color: #00ff88;
            letter-spacing: 0.4em; text-shadow: 0 0 20px rgba(0,255,136,0.4); }
  .expire { color: #6b7280; font-size: 0.7rem; margin-top: 8px;
            letter-spacing: 0.1em; text-transform: uppercase; }
  .warn   { color: #ff6b35; font-size: 0.75rem; line-height: 1.6; }
  .footer { background: #0d1117; padding: 20px 32px; text-align: center;
            border-top: 1px solid #1f2937; }
  .foot-text { color: #374151; font-size: 0.65rem; letter-spacing: 0.1em; }
</style>
</head>
<body>
<div class="wrap">
  <div class="header">
    <div class="logo">JERRY</div>
    <div class="sub">Web3 Community Bot</div>
  </div>
  <div class="body">
    <div class="hi">Hey ${name} 👋</div>
    <div class="msg">
      You're almost in. Enter this code to verify your email address
      and activate your Jerry Bot account.
    </div>
    <div class="code-box">
      <div class="code">${code}</div>
      <div class="expire">⏱ Expires in 10 minutes</div>
    </div>
    <div class="warn">
      ⚠️ If you didn't request this, ignore this email.
      Never share this code with anyone — Jerry will never ask for it.
    </div>
  </div>
  <div class="footer">
    <div class="foot-text">© Jerry Bot — TMM Web3 Community</div>
  </div>
</div>
</body>
</html>
  `.trim();
}

// ── Welcome email template ─────────────────────────────────────────────────
function welcomeEmailHTML(name, role) {
  const isAdmin = role === "admin";
  return `
<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<style>
  body { background: #080a0f; margin: 0; padding: 0; font-family: 'Courier New', monospace; }
  .wrap { max-width: 520px; margin: 40px auto; background: #111827;
          border: 1px solid #1f2937; border-radius: 12px; overflow: hidden; }
  .header { background: #0d1117; padding: 32px; text-align: center;
            border-bottom: 1px solid #1f2937; }
  .logo { font-size: 2.5rem; font-weight: 900; color: #00ff88;
          letter-spacing: 0.1em; font-family: serif; }
  .body { padding: 36px 32px; }
  .title { color: #e5e7eb; font-size: 1.4rem; font-weight: 900;
           margin-bottom: 16px; }
  .msg { color: #9ca3af; font-size: 0.85rem; line-height: 1.7; }
  .badge { display: inline-block; background: ${isAdmin ? "rgba(251,191,36,0.1)" : "rgba(0,255,136,0.1)"};
           border: 1px solid ${isAdmin ? "#fbbf24" : "#00ff88"};
           color: ${isAdmin ? "#fbbf24" : "#00ff88"};
           padding: 6px 16px; border-radius: 20px; font-size: 0.75rem;
           letter-spacing: 0.15em; text-transform: uppercase;
           margin: 20px 0; display: block; width: fit-content; }
  .footer { background: #0d1117; padding: 20px 32px; text-align: center;
            border-top: 1px solid #1f2937; }
  .foot-text { color: #374151; font-size: 0.65rem; }
</style>
</head>
<body>
<div class="wrap">
  <div class="header">
    <div class="logo">🧁 JERRY</div>
  </div>
  <div class="body">
    <div class="title">Welcome, ${name}!</div>
    <div class="badge">${isAdmin ? "🛡️ Admin Account" : "👤 Individual Account"}</div>
    <div class="msg">
      Your account is verified and ready to go.
      ${isAdmin
        ? "Keep your 8-digit admin key safe — you'll need it every time you log in as admin."
        : "You can now access Jerry Bot and start tracking wallets, minting NFTs, and more."
      }
    </div>
  </div>
  <div class="footer">
    <div class="foot-text">© Jerry Bot — TMM Web3 Community</div>
  </div>
</div>
</body>
</html>
  `.trim();
}

// ── Send functions ─────────────────────────────────────────────────────────

export async function sendOTPEmail(email, name, code) {
  await transporter.sendMail({
    from:    process.env.EMAIL_FROM,
    to:      email,
    subject: `${code} — Your Jerry Bot verification code`,
    html:    otpEmailHTML(code, name),
  });
}

export async function sendWelcomeEmail(email, name, role) {
  await transporter.sendMail({
    from:    process.env.EMAIL_FROM,
    to:      email,
    subject: `Welcome to Jerry Bot, ${name}! 🧁`,
    html:    welcomeEmailHTML(name, role),
  });
}
