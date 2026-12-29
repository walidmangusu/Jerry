// ── db.js ──────────────────────────────────────────────────────────────────
//
//  SQLite database via better-sqlite3
//  Tables:
//    users     — registered accounts
//    otp_codes — pending email verifications
//    sessions  — active JWT session log
//
// ──────────────────────────────────────────────────────────────────────────

import Database from "better-sqlite3";
import path     from "path";
import fs       from "fs";

// ── Setup data directory ───────────────────────────────────────────────────
const DATA_DIR = "./data";
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, "jerry.db");
const db = new Database(DB_PATH);

// ── Performance settings ───────────────────────────────────────────────────
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// ── Schema ─────────────────────────────────────────────────────────────────
db.exec(`

  -- Users table
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    first_name    TEXT    NOT NULL,
    last_name     TEXT    NOT NULL DEFAULT '',
    email         TEXT    NOT NULL UNIQUE,
    phone         TEXT    NOT NULL,
    password_hash TEXT    NOT NULL,
    wallet_address TEXT   NOT NULL,
    wallet_type   TEXT    NOT NULL DEFAULT 'evm',   -- 'evm' | 'sol'
    role          TEXT    NOT NULL DEFAULT 'individual', -- 'individual' | 'admin'
    admin_key     TEXT,                              -- hashed admin key (admin only)
    is_verified   INTEGER NOT NULL DEFAULT 0,        -- 0 = pending, 1 = verified
    created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    last_login    TEXT
  );

  -- OTP codes table
  CREATE TABLE IF NOT EXISTS otp_codes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    email      TEXT    NOT NULL,
    code       TEXT    NOT NULL,
    expires_at TEXT    NOT NULL,
    used       INTEGER NOT NULL DEFAULT 0,
    attempts   INTEGER NOT NULL DEFAULT 0,
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  -- Revoked JWT ids (logout / refresh rotation)
  CREATE TABLE IF NOT EXISTS revoked_tokens (
    jti        TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL
  );

  -- Session log (optional but useful for security audits)
  CREATE TABLE IF NOT EXISTS sessions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    token_hash TEXT    NOT NULL,
    created_at TEXT    NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT    NOT NULL
  );

`);

// ── User queries ───────────────────────────────────────────────────────────

export const userQueries = {

  create: db.prepare(`
    INSERT INTO users
      (first_name, last_name, email, phone, password_hash,
       wallet_address, wallet_type, role, admin_key)
    VALUES
      (@firstName, @lastName, @email, @phone, @passwordHash,
       @walletAddress, @walletType, @role, @adminKey)
  `),

  findByEmail: db.prepare(`
    SELECT * FROM users WHERE email = ?
  `),

  findById: db.prepare(`
    SELECT * FROM users WHERE id = ?
  `),

  verify: db.prepare(`
    UPDATE users SET is_verified = 1 WHERE email = ?
  `),

  updateLastLogin: db.prepare(`
    UPDATE users SET last_login = datetime('now') WHERE id = ?
  `),

  exists: db.prepare(`
    SELECT id FROM users WHERE email = ?
  `),

  deleteById: db.prepare(`DELETE FROM users WHERE id = ?`),

};

// ── OTP queries ────────────────────────────────────────────────────────────

export const otpQueries = {

  create: db.prepare(`
    INSERT INTO otp_codes (email, code, expires_at)
    VALUES (@email, @code, @expiresAt)
  `),

  findLatest: db.prepare(`
    SELECT * FROM otp_codes
    WHERE email = ?
      AND used = 0
      AND expires_at > datetime('now')
    ORDER BY created_at DESC
    LIMIT 1
  `),

  addAttempt: db.prepare(`UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?`),

  deleteByEmail: db.prepare(`DELETE FROM otp_codes WHERE email = ?`),

  markUsed: db.prepare(`
    UPDATE otp_codes SET used = 1 WHERE id = ?
  `),

  // Cleanup expired codes (run periodically)
  purgeExpired: db.prepare(`
    DELETE FROM otp_codes WHERE expires_at < datetime('now') OR used = 1
  `),

};

// ── Session queries ────────────────────────────────────────────────────────

export const revokeQueries = {
  revoke: db.prepare(`INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)`),
  isRevoked: db.prepare(`SELECT 1 AS r FROM revoked_tokens WHERE jti = ?`),
  purge: db.prepare(`DELETE FROM revoked_tokens WHERE expires_at < ?`),
};

export const sessionQueries = {
  deleteByUser: db.prepare(`DELETE FROM sessions WHERE user_id = ?`),

  create: db.prepare(`
    INSERT INTO sessions (user_id, token_hash, expires_at)
    VALUES (@userId, @tokenHash, @expiresAt)
  `),

};

// ── Cleanup job (runs every hour) ──────────────────────────────────────────
setInterval(() => {
  otpQueries.purgeExpired.run();
  revokeQueries.purge.run(Math.floor(Date.now() / 1000));
}, 60 * 60 * 1000);

export default db;
