// ── ops/vault.js ───────────────────────────────────────────────────────────
//  Replaces the old hardcoded PIN "jerry". Each user's wallet-encryption
//  passphrase is derived from a server secret (VAULT_SECRET) + their user id,
//  so stored keys are useless without the server's .env.
import crypto from "crypto";

export function vaultSecret() {
  const s = process.env.VAULT_SECRET;
  if (!s || s.length < 32 || /change|your_|example/i.test(s)) {
    throw new Error("VAULT_SECRET missing/weak: set a random value of 32+ chars in .env (openssl rand -hex 32)");
  }
  return s;
}

/** Deterministic per-user passphrase (hex). */
export function vaultPin(userId) {
  return crypto.createHmac("sha256", vaultSecret()).update(`jerry-vault:${userId}`).digest("hex");
}
