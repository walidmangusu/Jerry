// ── tracker.js ─────────────────────────────────────────────────────────────
//
//  Real-time wallet tracker using Etherscan + block explorer APIs
//  Polls every 30s for new transactions per tracked address
//
//  Supported chains:
//    eth · bsc · polygon · base · arbitrum · zora
//
// ──────────────────────────────────────────────────────────────────────────

import fs from "fs";

// ── Explorer API config (Etherscan API V2 + Zora Blockscout) ───────────────
const ETHERSCAN_V2_API = "https://api.etherscan.io/v2/api";
const etherscanKey = () => process.env.ETHERSCAN_API_KEY || "YourApiKeyToken";

const CHAINS = {
  eth: {
    name:     "Ethereum",
    symbol:   "ETH",
    api:      ETHERSCAN_V2_API,
    chainId:  "1",
    key:      etherscanKey,
    explorer: "https://etherscan.io",
    color:    "⟠",
  },
  bsc: {
    name:     "BNB Chain",
    symbol:   "BNB",
    api:      ETHERSCAN_V2_API,
    chainId:  "56",
    key:      () => process.env.BSCSCAN_API_KEY || etherscanKey(),
    explorer: "https://bscscan.com",
    color:    "🟡",
  },
  polygon: {
    name:     "Polygon",
    symbol:   "MATIC",
    api:      ETHERSCAN_V2_API,
    chainId:  "137",
    key:      () => process.env.POLYGONSCAN_API_KEY || etherscanKey(),
    explorer: "https://polygonscan.com",
    color:    "🟣",
  },
  base: {
    name:     "Base",
    symbol:   "ETH",
    api:      ETHERSCAN_V2_API,
    chainId:  "8453",
    key:      () => process.env.BASESCAN_API_KEY || etherscanKey(),
    explorer: "https://basescan.org",
    color:    "🔵",
  },
  arbitrum: {
    name:     "Arbitrum",
    symbol:   "ETH",
    api:      ETHERSCAN_V2_API,
    chainId:  "42161",
    key:      () => process.env.ARBISCAN_API_KEY || etherscanKey(),
    explorer: "https://arbiscan.io",
    color:    "🔷",
  },
  zora: {
    name:     "Zora",
    symbol:   "ETH",
    api:      "https://explorer.zora.energy/api",
    chainId:  null,
    key:      () => "zora",
    explorer: "https://explorer.zora.energy",
    color:    "⭕",
  },
};

export const SUPPORTED_CHAINS = Object.keys(CHAINS);

// ── Persistent tracker store ───────────────────────────────────────────────
const STORE_FILE = "./data/trackers.json";
if (!fs.existsSync("./data")) fs.mkdirSync("./data", { recursive: true });

function loadTrackers() {
  try {
    if (fs.existsSync(STORE_FILE)) return JSON.parse(fs.readFileSync(STORE_FILE, "utf-8"));
  } catch {}
  return {};
}

function saveTrackers(data) {
  fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 2));
}

// ── In-memory active trackers ──────────────────────────────────────────────
//  key: `${userId}:${address}:${chain}`
//  value: { address, chain, userId, chatId, lastTxHash, label }
const activeTrackers = new Map();
let   pollingTimer   = null;
const POLL_MS        = 30_000; // 30 seconds

// ── Build explorer request URL (adds chainid for Etherscan V2) ────────────
function buildExplorerUrl(cfg, params) {
  const url = new URL(cfg.api);
  if (cfg.chainId) url.searchParams.set("chainid", cfg.chainId);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, String(v));
  }
  url.searchParams.set("apikey", cfg.key());
  return url.toString();
}

// ── Fetch latest tx from explorer API ─────────────────────────────────────
async function fetchLatestTx(address, chain) {
  const cfg = CHAINS[chain];
  if (!cfg) return null;

  const url = buildExplorerUrl(cfg, {
    module: "account",
    action: "txlist",
    address,
    startblock: "0",
    endblock: "99999999",
    page: "1",
    offset: "1",
    sort: "desc",
  });

  try {
    const res  = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const data = await res.json();
    if (data.status === "1" && data.result?.length > 0) return data.result[0];
    if (data.status === "0" && typeof data.result === "string" && data.message !== "No transactions found") {
      console.warn(`[Tracker] API [${chain}]:`, data.result);
    }
  } catch (err) {
    console.error(`[Tracker] Fetch error [${chain}]:`, err.message);
  }
  return null;
}

// ── Fetch recent txns (for /txns command) ──────────────────────────────────
export async function fetchRecentTxns(address, chain = "eth", limit = 5) {
  const cfg = CHAINS[chain];
  if (!cfg) return null;

  const url = buildExplorerUrl(cfg, {
    module: "account",
    action: "txlist",
    address,
    startblock: "0",
    endblock: "99999999",
    page: "1",
    offset: limit,
    sort: "desc",
  });

  try {
    const res  = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const data = await res.json();
    if (data.status === "1") return data.result || [];
    if (data.status === "0" && typeof data.result === "string" && data.message !== "No transactions found") {
      console.warn(`[Tracker] fetchRecentTxns [${chain}]:`, data.result);
    }
    return [];
  } catch (err) {
    console.error("[Tracker] fetchRecentTxns error:", err.message);
    return null;
  }
}

// ── Fetch wallet balance ───────────────────────────────────────────────────
export async function fetchBalance(address, chain = "eth") {
  const cfg = CHAINS[chain];
  if (!cfg) return null;

  const url = buildExplorerUrl(cfg, {
    module: "account",
    action: "balance",
    address,
    tag: "latest",
  });

  try {
    const res  = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const data = await res.json();
    if (data.status === "1") {
      return (parseFloat(data.result) / 1e18).toFixed(6);
    }
    if (data.status === "0" && typeof data.result === "string") {
      console.warn(`[Tracker] fetchBalance [${chain}]:`, data.result);
    }
  } catch (err) {
    console.error(`[Tracker] fetchBalance error [${chain}]:`, err.message);
  }
  return null;
}

// ── Format a single transaction ────────────────────────────────────────────
export function formatTx(tx, chain, highlight = false) {
  const cfg     = CHAINS[chain] || CHAINS.eth;
  const value   = (parseFloat(tx.value) / 1e18).toFixed(6);
  const status  = tx.isError === "0" ? "✅ Success" : "❌ Failed";
  const date    = new Date(parseInt(tx.timeStamp) * 1000);
  const time    = date.toUTCString().slice(0, 25);
  const from    = `${tx.from.slice(0,8)}...${tx.from.slice(-5)}`;
  const to      = tx.to ? `${tx.to.slice(0,8)}...${tx.to.slice(-5)}` : "Contract Create";
  const gas     = parseInt(tx.gasUsed).toLocaleString();
  const method  = tx.functionName ? tx.functionName.split("(")[0] : "Transfer";
  const prefix  = highlight ? "🔔 *New Transaction Detected!*\n\n" : "";

  return (
    `${prefix}` +
    `${cfg.color} \`${cfg.name.toUpperCase()}\`  ${status}\n\n` +
    `📋 *${method}*\n` +
    `📤 From: \`${from}\`\n` +
    `📥 To:   \`${to}\`\n` +
    `💸 Value: *${value} ${cfg.symbol}*\n` +
    `⛽ Gas Used: ${gas}\n` +
    `🕐 Time: ${time}\n` +
    `🔗 [View on Explorer](${cfg.explorer}/tx/${tx.hash})`
  );
}

// ── Format wallet summary ──────────────────────────────────────────────────
export async function formatWalletSummary(address, chain = "eth") {
  const cfg     = CHAINS[chain] || CHAINS.eth;
  const balance = await fetchBalance(address, chain);
  const txns    = await fetchRecentTxns(address, chain, 3);

  const short = `${address.slice(0,8)}...${address.slice(-6)}`;
  let   out   =
    `${cfg.color} *Wallet Summary — ${cfg.name}*\n\n` +
    `📍 \`${address}\`\n` +
    `💰 Balance: *${balance ?? "N/A"} ${cfg.symbol}*\n\n`;

  if (!txns || txns.length === 0) {
    out += `📭 No transactions found.`;
  } else {
    out += `*Last ${txns.length} transactions:*\n${"─".repeat(30)}\n`;
    out += txns.map(tx => {
      const val    = (parseFloat(tx.value) / 1e18).toFixed(4);
      const method = tx.functionName ? tx.functionName.split("(")[0] : "Transfer";
      const status = tx.isError === "0" ? "✅" : "❌";
      const time   = new Date(parseInt(tx.timeStamp) * 1000).toLocaleDateString();
      return `${status} \`${method}\` · ${val} ${cfg.symbol} · ${time}`;
    }).join("\n");
  }

  return out;
}

// ── Start tracking a wallet ────────────────────────────────────────────────
export async function startTracking({ userId, chatId, address, chain = "eth", label = null, onNewTx }) {
  const key = `${userId}:${address.toLowerCase()}:${chain}`;

  if (activeTrackers.has(key)) return { alreadyTracking: true };

  // First poll — get current latest tx as baseline (don't alert on it)
  const latestTx = await fetchLatestTx(address, chain);

  activeTrackers.set(key, {
    userId, chatId, address, chain, label,
    lastTxHash: latestTx?.hash || null,
    onNewTx,
  });

  // Persist tracker
  const store = loadTrackers();
  if (!store[userId]) store[userId] = [];
  const existing = store[userId].findIndex(t => t.address.toLowerCase() === address.toLowerCase() && t.chain === chain);
  const entry    = { address, chain, label: label || address.slice(0,8), chatId };
  if (existing >= 0) store[userId][existing] = entry;
  else               store[userId].push(entry);
  saveTrackers(store);

  // Start polling if not running
  if (!pollingTimer) {
    pollingTimer = setInterval(pollAll, POLL_MS);
    console.log("🔍 Tracker polling started");
  }

  return { alreadyTracking: false };
}

// ── Stop tracking ──────────────────────────────────────────────────────────
export function stopTracking(userId, address, chain = "eth") {
  const key = `${userId}:${address.toLowerCase()}:${chain}`;
  activeTrackers.delete(key);

  // Remove from store
  const store = loadTrackers();
  if (store[userId]) {
    store[userId] = store[userId].filter(
      t => !(t.address.toLowerCase() === address.toLowerCase() && t.chain === chain)
    );
    if (store[userId].length === 0) delete store[userId];
    saveTrackers(store);
  }

  // Stop timer if nothing tracked
  if (activeTrackers.size === 0 && pollingTimer) {
    clearInterval(pollingTimer);
    pollingTimer = null;
    console.log("🔍 Tracker polling stopped");
  }
}

// ── Stop all trackers for a user ───────────────────────────────────────────
export function stopAllTracking(userId) {
  for (const key of activeTrackers.keys()) {
    if (key.startsWith(`${userId}:`)) activeTrackers.delete(key);
  }
  const store = loadTrackers();
  delete store[userId];
  saveTrackers(store);
}

// ── Get active trackers for a user ────────────────────────────────────────
export function getUserTrackers(userId) {
  return [...activeTrackers.entries()]
    .filter(([k]) => k.startsWith(`${userId}:`))
    .map(([, v]) => v);
}

// ── Restore trackers on bot restart ───────────────────────────────────────
export function restoreTrackers(onNewTx) {
  const store = loadTrackers();
  let   count = 0;
  for (const [userId, trackers] of Object.entries(store)) {
    for (const t of trackers) {
      const key = `${userId}:${t.address.toLowerCase()}:${t.chain}`;
      if (!activeTrackers.has(key)) {
        activeTrackers.set(key, {
          userId, chatId: t.chatId,
          address: t.address, chain: t.chain,
          label: t.label, lastTxHash: null,
          onNewTx: (msg) => onNewTx(t.chatId, msg),
        });
        count++;
      }
    }
  }
  if (count > 0 && !pollingTimer) {
    pollingTimer = setInterval(pollAll, POLL_MS);
    console.log(`🔍 Restored ${count} tracker(s)`);
  }
}

// ── Polling loop ───────────────────────────────────────────────────────────
async function pollAll() {
  for (const [, tracker] of activeTrackers.entries()) {
    try {
      const tx = await fetchLatestTx(tracker.address, tracker.chain);
      if (!tx) continue;

      // First-time baseline
      if (tracker.lastTxHash === null) {
        tracker.lastTxHash = tx.hash;
        continue;
      }

      // New transaction detected
      if (tx.hash !== tracker.lastTxHash) {
        tracker.lastTxHash = tx.hash;
        const label = tracker.label || `${tracker.address.slice(0,8)}...`;
        const msg   = `*👁 Watching: ${label}*\n\n` + formatTx(tx, tracker.chain, true);
        tracker.onNewTx(msg, tx, tracker.chain);
      }
    } catch (err) {
      console.error("[Tracker] Poll error:", err.message);
    }
  }
}

export { CHAINS };
