// ── ops/analytics.js ───────────────────────────────────────────────────────
//  Privacy-preserving, first-party analytics: event counts per day and a
//  daily-active-user count using salted one-way hashes (no raw IDs stored,
//  no wallet addresses, no message text). Admin reads it with /stats.
import fs from "fs";
import crypto from "crypto";

const FILE = "./data/analytics.json";
function load() { try { return JSON.parse(fs.readFileSync(FILE, "utf-8")); } catch { return {}; } }
function save(d) { fs.mkdirSync("./data", { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(d)); }
const hash = (id) => crypto.createHash("sha256").update(`${process.env.ANALYTICS_SALT || "jerry"}:${id}:${new Date().toISOString().slice(0, 10)}`).digest("hex").slice(0, 12);

export function track(event, userId = null) {
  const d = load(); const day = new Date().toISOString().slice(0, 10);
  d[day] ||= { events: {}, dau: [] };
  d[day].events[event] = (d[day].events[event] || 0) + 1;
  if (userId != null) { const h = hash(userId); if (!d[day].dau.includes(h)) d[day].dau.push(h); }
  const days = Object.keys(d).sort(); for (const old of days.slice(0, -60)) delete d[old]; // keep 60 days
  save(d);
}

export function summary(days = 7) {
  const d = load(); const keys = Object.keys(d).sort().slice(-days);
  const totals = {}; let dau = {};
  for (const k of keys) { for (const [e, n] of Object.entries(d[k].events)) totals[e] = (totals[e] || 0) + n; dau[k] = d[k].dau.length; }
  return { days: keys.length, totals, dau };
}
