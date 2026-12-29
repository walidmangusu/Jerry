// ── ops/limits.js ──────────────────────────────────────────────────────────
//  1. Per-user rate limiting (sliding window, in memory)
//  2. Daily spend cap per user (ETH, wei-precise, persisted)
//  3. Daily AI token budget per user (persisted)
import fs from "fs";

const FILE = "./data/limits.json";
function load() { try { return JSON.parse(fs.readFileSync(FILE, "utf-8")); } catch { return {}; } }
function save(d) { fs.mkdirSync("./data", { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(d)); }
const day = () => new Date().toISOString().slice(0, 10);

// ── Rate limit ─────────────────────────────────────────────────────────────
const hits = new Map();
export function rateLimited(userId, { max = 20, windowMs = 10_000, now = Date.now() } = {}) {
  const arr = (hits.get(userId) || []).filter(t => now - t < windowMs);
  arr.push(now);
  hits.set(userId, arr);
  return arr.length > max;
}
export function _resetRate() { hits.clear(); }

// ── Spend cap ──────────────────────────────────────────────────────────────
export const dailySpendCapWei = () => BigInt(Math.round(Number(process.env.MAX_DAILY_SPEND_ETH || 0.05) * 1e6)) * 10n ** 12n;
export const perTxCapWei = () => BigInt(Math.round(Number(process.env.MAX_TX_VALUE_ETH || 0.02) * 1e6)) * 10n ** 12n;

/** Check before firing. totalWei = value*txCount (+ gas budget if you want). */
export function checkSpend(userId, totalWei, perTxWei) {
  if (perTxWei > perTxCapWei()) return { ok: false, reason: `Per-tx value exceeds cap (${process.env.MAX_TX_VALUE_ETH || 0.02} ETH).` };
  const s = load(); const rec = s[userId]?.spend?.day === day() ? s[userId].spend : { day: day(), wei: "0" };
  if (BigInt(rec.wei) + totalWei > dailySpendCapWei()) return { ok: false, reason: `Daily spend cap reached (${process.env.MAX_DAILY_SPEND_ETH || 0.05} ETH/day).` };
  return { ok: true };
}
export function recordSpend(userId, totalWei) {
  const s = load(); s[userId] ||= {};
  const rec = s[userId].spend?.day === day() ? s[userId].spend : { day: day(), wei: "0" };
  rec.wei = (BigInt(rec.wei) + totalWei).toString(); s[userId].spend = rec; save(s);
}

// ── AI token budget ────────────────────────────────────────────────────────
export function tokensLeft(userId, dailyBudget = Number(process.env.AI_DAILY_TOKENS || 20000)) {
  const s = load(); const rec = s[userId]?.tokens?.day === day() ? s[userId].tokens : { day: day(), used: 0 };
  return Math.max(0, dailyBudget - rec.used);
}
export function recordTokens(userId, used) {
  const s = load(); s[userId] ||= {};
  const rec = s[userId].tokens?.day === day() ? s[userId].tokens : { day: day(), used: 0 };
  rec.used += used; s[userId].tokens = rec; save(s);
}
