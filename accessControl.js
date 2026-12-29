// ── accessControl.js ───────────────────────────────────────────────────────
//  Gate: users need an active plan (redeem code / pay ETH / free trial) before
//  using Jerry. Admins (ADMIN_IDS) bypass. Payment txs are verified on-chain via
//  Etherscan and each txHash can be claimed ONCE (replay-proof).
import fs from "fs";
import crypto from "crypto";

const FILE = "./data/access.json";
const DAY = 86_400_000;

export const PLANS = {
  trial:    { label: "Free Trial", days: 3,  priceEth: "0" },
  basic:    { label: "Basic",      days: 30, priceEth: "0.005" },
  pro:      { label: "Pro",        days: 90, priceEth: "0.012" },
  lifetime: { label: "Lifetime",   days: null, priceEth: "0.025" },
};

function load() { try { return JSON.parse(fs.readFileSync(FILE, "utf-8")); } catch { return { users: {}, codes: {}, usedTx: {} }; } }
function save(d) { fs.mkdirSync("./data", { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(d, null, 2)); }

export function isAdmin(userId) { return (process.env.ADMIN_IDS || "").split(",").map(s => s.trim()).filter(Boolean).includes(String(userId)); }

export function hasAccess(userId, now = Date.now()) {
  if (isAdmin(userId)) return true;
  const u = load().users[String(userId)];
  if (!u) return false;
  return u.expiresAt === null || u.expiresAt > now;
}

export function accessInfo(userId) {
  if (isAdmin(userId)) return { plan: "admin", expiresAt: null };
  return load().users[String(userId)] || null;
}

function grant(d, userId, plan, now = Date.now()) {
  const p = PLANS[plan]; const cur = d.users[String(userId)];
  const base = cur?.expiresAt && cur.expiresAt > now ? cur.expiresAt : now; // extend, don't reset
  d.users[String(userId)] = { plan, grantedAt: now, expiresAt: p.days === null || cur?.expiresAt === null ? null : base + p.days * DAY };
  return d.users[String(userId)];
}

export function startTrial(userId, now = Date.now()) {
  const d = load();
  if (d.users[String(userId)]?.trialUsed || (d.users[String(userId)] && d.users[String(userId)].plan !== "trial")) return { ok: false, reason: "Trial already used." };
  const g = grant(d, userId, "trial", now); g.trialUsed = true; save(d);
  return { ok: true, access: g };
}

// ── Codes ──────────────────────────────────────────────────────────────────
export function generateCode(plan, createdBy = "admin", uses = 1) {
  if (!PLANS[plan]) throw new Error("Unknown plan");
  const d = load(); const code = crypto.randomBytes(4).toString("hex").toUpperCase(); // 8 hex chars
  d.codes[code] = { plan, createdBy, usesLeft: uses, createdAt: Date.now() };
  save(d); return code;
}

export function redeemCode(userId, rawCode, now = Date.now()) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!/^[A-F0-9]{8}$/.test(code)) return { ok: false, reason: "Invalid code format." };
  const d = load(); const c = d.codes[code];
  if (!c || c.usesLeft <= 0) return { ok: false, reason: "Code invalid or already used." };
  c.usesLeft--; const access = grant(d, userId, c.plan, now); save(d);
  return { ok: true, plan: c.plan, access };
}

// ── On-chain payment ───────────────────────────────────────────────────────
export function planForAmount(wei) {
  const w = BigInt(wei);
  const toWei = (eth) => BigInt(Math.round(Number(eth) * 1e6)) * 10n ** 12n;
  return ["lifetime", "pro", "basic"].find(p => w >= toWei(PLANS[p].priceEth)) || null;
}

/** Verify an ETH transfer to PAYMENT_WALLET_ADDRESS and grant access. fetchImpl injectable. */
export async function verifyPayment(userId, txHash, { fetchImpl = fetch, now = Date.now() } = {}) {
  const pay = (process.env.PAYMENT_WALLET_ADDRESS || "").toLowerCase();
  if (!pay) return { ok: false, reason: "Payments not configured." };
  if (!/^0x[a-fA-F0-9]{64}$/.test(txHash || "")) return { ok: false, reason: "Invalid tx hash." };
  const hash = txHash.toLowerCase();
  const d0 = load();
  if (d0.usedTx[hash]) return { ok: false, reason: "That transaction was already claimed." };

  const url = `https://api.etherscan.io/api?module=proxy&action=eth_getTransactionByHash&txhash=${hash}&apikey=${process.env.ETHERSCAN_API_KEY || ""}`;
  const rcpt = `https://api.etherscan.io/api?module=proxy&action=eth_getTransactionReceipt&txhash=${hash}&apikey=${process.env.ETHERSCAN_API_KEY || ""}`;
  let tx, rc;
  try {
    tx = (await (await fetchImpl(url, { signal: AbortSignal.timeout(8000) })).json()).result;
    rc = (await (await fetchImpl(rcpt, { signal: AbortSignal.timeout(8000) })).json()).result;
  } catch { return { ok: false, reason: "Couldn't reach Etherscan. Try again shortly." }; }
  if (!tx || !rc) return { ok: false, reason: "Transaction not found (wait for it to confirm)." };
  if (rc.status !== "0x1") return { ok: false, reason: "Transaction failed on-chain." };
  if ((tx.to || "").toLowerCase() !== pay) return { ok: false, reason: "Not sent to the payment address." };
  const plan = planForAmount(BigInt(tx.value));
  if (!plan) return { ok: false, reason: "Amount below the cheapest plan." };

  const d = load();                                   // re-load → claim atomically (single-threaded)
  if (d.usedTx[hash]) return { ok: false, reason: "That transaction was already claimed." };
  d.usedTx[hash] = { userId: String(userId), at: now, plan };
  const access = grant(d, userId, plan, now); save(d);
  return { ok: true, plan, access };
}

export function formatPlans() {
  return Object.entries(PLANS).filter(([k]) => k !== "trial").map(([, p]) => `• *${p.label}* — ${p.priceEth} ETH / ${p.days ? p.days + " days" : "forever"}`).join("\n");
}
