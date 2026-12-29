// ── config.js ──────────────────────────────────────────────────────────────
//
//  Persistent per-user config store
//  Mirrors every setting seen in the Contract Interactor dashboard
//
// ──────────────────────────────────────────────────────────────────────────

import fs from "fs";

const FILE = "./data/configs.json";
if (!fs.existsSync("./data")) fs.mkdirSync("./data", { recursive: true });

// ── Default config for new users ───────────────────────────────────────────
export const DEFAULT_CONFIG = {
  // ── Contract ──────────────────────────────────────────────────────────
  ca:           null,   // contract address
  params:       null,   // calldata / function params
  payable:      "0",   // ETH value to send

  // ── Gas ───────────────────────────────────────────────────────────────
  mintingGwei:  2,
  priorityGwei: 2,
  gasLimit:     350000,

  // ── Chain & RPC ───────────────────────────────────────────────────────
  chain:        "ETH",           // ETH | ETH-FLASHBOT | BASE | POLYGON | ARB
  rpc:          "Default",

  // ── Spam ──────────────────────────────────────────────────────────────
  spamTxs:      1,
  delayMs:      0,
  fbRetries:    false,

  // ── Auto trigger ──────────────────────────────────────────────────────
  autoTrigger:  false,
  turbo:        true,    // ⚡ pre-signed, parallel-broadcast minter

  // ── Wallets ───────────────────────────────────────────────────────────
  walletGroup:   "main",
  walletsToUse:  1,

  // ── Module ────────────────────────────────────────────────────────────
  module:       "None",   // None | OpenSea | Custom
  methodId:     "None",

  // ── Pending input state (for step-by-step input) ───────────────────────
  awaitingInput: null,    // which field is being set
};

// ── Load / Save ────────────────────────────────────────────────────────────
function load() {
  try {
    if (fs.existsSync(FILE)) return JSON.parse(fs.readFileSync(FILE, "utf-8"));
  } catch {}
  return {};
}

function save(store) {
  fs.writeFileSync(FILE, JSON.stringify(store, null, 2));
}

// ── Public API ─────────────────────────────────────────────────────────────

export function getConfig(userId) {
  const store = load();
  if (!store[userId]) {
    store[userId] = { ...DEFAULT_CONFIG };
    save(store);
  }
  return store[userId];
}

export function updateConfig(userId, updates) {
  const store = load();
  store[userId] = { ...getConfig(userId), ...updates };
  save(store);
  return store[userId];
}

export function resetConfig(userId) {
  const store = load();
  store[userId] = { ...DEFAULT_CONFIG };
  save(store);
}

// ── Format config summary (matches the video layout) ──────────────────────
export function formatConfig(cfg) {
  const ca       = cfg.ca     ? `\`${cfg.ca.slice(0,8)}...${cfg.ca.slice(-4)}\`` : "❌ Not set";
  const params   = cfg.params ? `\`${cfg.params.slice(0,10)}...\``                : "❌ Not set";
  const atIcon   = cfg.autoTrigger ? "✅" : "❌";
  const turboIcon = cfg.turbo === false ? "❌" : "✅";
  const fbIcon   = cfg.fbRetries   ? "✅" : "❌";

  return (
    `⚡ *Contract Interactor — Jerry*\n` +
    `🚀 Interact with contracts, mint NFTs, manage wallets & automate transactions.\n\n` +
    `👤 *Current Config:*\n` +
    `• CA: ${ca}\n` +
    `• Params: ${params}\n` +
    `• Payable: ${cfg.payable} ETH\n` +
    `• Base Gwei: \`fetching...\`\n` +
    `• Minting Gwei: ${cfg.mintingGwei} · Priority: ${cfg.priorityGwei}\n` +
    `• Gas Limit: ${cfg.gasLimit}\n` +
    `• Auto Trigger: ${atIcon}\n` +
    `• Spam: ${cfg.spamTxs} txs · ${cfg.delayMs}ms delay\n` +
    `• FB Retries: ${fbIcon}\n` +
    `• ⚡ Turbo: ${cfg.turbo === false ? "❌" : "✅"}`
  );
}
