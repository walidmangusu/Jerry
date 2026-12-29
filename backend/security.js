// ── security.js ── pure helpers (no deps) so they are unit-testable ─────────
import crypto from "crypto";

export function requireStrongSecret(name, value, min = 32) {
  if (!value || value.length < min || /your_|change|example|secret_key_here/i.test(value))
    throw new Error(`${name} is missing or weak (need ${min}+ random chars).`);
  return value;
}
/** HMAC of an OTP bound to its email, so DB leaks don't reveal codes. */
export function hashOtp(email, code, secret) {
  return crypto.createHmac("sha256", secret).update(`${String(email).toLowerCase()}:${String(code)}`).digest("hex");
}
export function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
export const MAX_OTP_ATTEMPTS = 5;
export function newJti() { return crypto.randomUUID(); }
