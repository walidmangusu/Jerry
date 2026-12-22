// ── groupCollector.js ──────────────────────────────────────────────────────
//
//  Group Wallet Collector
//  Collects EVM / Solana wallet addresses from Telegram group members
//
//  How it works:
//    Admin runs /collect in a group → bot opens a session
//    Any member sends /submit 0xAddress → saved to the group's list
//    Admin runs /submissions to view list or download CSV
//    Admin runs /stopcollect to close the session
//
//  Supports multiple concurrent group sessions
//
// ──────────────────────────────────────────────────────────────────────────

import fs from "fs";

const FILE = "./data/group-wallets.json";
if (!fs.existsSync("./data")) fs.mkdirSync("./data", { recursive: true });

// ── Validation ─────────────────────────────────────────────────────────────
export function isEVM(addr) { return /^0x[a-fA-F0-9]{40}$/.test(addr); }
export function isSol(addr) { return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr); }
export function detectWalletType(addr) {
  if (isEVM(addr)) return "evm";
  if (isSol(addr)) return "sol";
  return null;
}

// ── Persistent store ───────────────────────────────────────────────────────
function load() {
  try {
    if (fs.existsSync(FILE)) return JSON.parse(fs.readFileSync(FILE, "utf-8"));
  } catch {}
  return { sessions: {}, submissions: {} };
}

function save(data) {
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

// ── Session management ─────────────────────────────────────────────────────

/**
 * Open a collection session in a group
 * @param {string} groupId    — Telegram chat ID (group)
 * @param {string} adminId    — User ID who started it
 * @param {string} label      — Custom label e.g. "TMM Airdrop Round 1"
 * @param {string} walletType — "evm" | "sol" | "both"
 */
export function openSession(groupId, adminId, label = "Wallet Collection", walletType = "both") {
  const data = load();
  if (!data.sessions) data.sessions = {};

  data.sessions[groupId] = {
    adminId,
    label,
    walletType,
    openedAt: new Date().toISOString(),
    active:   true,
  };

  if (!data.submissions) data.submissions = {};
  if (!data.submissions[groupId]) data.submissions[groupId] = [];

  save(data);
}

/**
 * Close the session in a group
 */
export function closeSession(groupId) {
  const data = load();
  if (data.sessions?.[groupId]) {
    data.sessions[groupId].active   = false;
    data.sessions[groupId].closedAt = new Date().toISOString();
    save(data);
  }
}

/**
 * Check if a session is open in a group
 */
export function isSessionOpen(groupId) {
  const data = load();
  return data.sessions?.[groupId]?.active === true;
}

/**
 * Get session info
 */
export function getSession(groupId) {
  return load().sessions?.[groupId] || null;
}

// ── Submissions ────────────────────────────────────────────────────────────

/**
 * Submit a wallet address
 * Returns: "ok" | "duplicate" | "invalid" | "closed"
 */
export function submitWallet(groupId, userId, username, address) {
  const data = load();

  if (!data.sessions?.[groupId]?.active) return "closed";

  const type = detectWalletType(address);
  if (!type) return "invalid";

  const session = data.sessions[groupId];
  if (session.walletType !== "both" && type !== session.walletType) {
    return `wrong_type:${session.walletType}`;
  }

  if (!data.submissions[groupId]) data.submissions[groupId] = [];

  // One submission per user
  const existing = data.submissions[groupId].findIndex(s => s.userId === userId);
  if (existing >= 0) {
    // Update existing
    data.submissions[groupId][existing] = {
      userId, username, address, type,
      submittedAt: new Date().toISOString(),
    };
    save(data);
    return "updated";
  }

  data.submissions[groupId].push({
    userId, username, address, type,
    submittedAt: new Date().toISOString(),
  });
  save(data);
  return "ok";
}

/**
 * Get all submissions for a group
 */
export function getSubmissions(groupId) {
  return load().submissions?.[groupId] || [];
}

/**
 * Delete a submission (admin action)
 */
export function deleteSubmission(groupId, userId) {
  const data = load();
  if (data.submissions?.[groupId]) {
    data.submissions[groupId] = data.submissions[groupId].filter(s => s.userId !== userId);
    save(data);
  }
}

/**
 * Clear all submissions for a group
 */
export function clearSubmissions(groupId) {
  const data = load();
  if (data.submissions) data.submissions[groupId] = [];
  save(data);
}

// ── Export helpers ─────────────────────────────────────────────────────────

/**
 * Export submissions as CSV text
 */
export function exportCSV(groupId) {
  const subs = getSubmissions(groupId);
  if (subs.length === 0) return null;

  const header = "username,address,type,submittedAt";
  const rows   = subs.map(s =>
    `${s.username},${s.address},${s.type},${s.submittedAt}`
  );
  return [header, ...rows].join("\n");
}

/**
 * Export addresses only (one per line — for allowlist tools)
 */
export function exportAddressesOnly(groupId) {
  const subs = getSubmissions(groupId);
  if (subs.length === 0) return null;
  return subs.map(s => s.address).join("\n");
}

/**
 * Format submissions list for Telegram display
 */
export function formatSubmissions(groupId, page = 0, pageSize = 20) {
  const subs  = getSubmissions(groupId);
  const total = subs.length;

  if (total === 0) return { text: "📭 No wallets collected yet.", total: 0, pages: 0 };

  const start  = page * pageSize;
  const slice  = subs.slice(start, start + pageSize);
  const pages  = Math.ceil(total / pageSize);

  const lines = slice.map((s, i) => {
    const short = `${s.address.slice(0,8)}...${s.address.slice(-5)}`;
    const icon  = s.type === "evm" ? "⟠" : "◎";
    return `${start + i + 1}. ${icon} @${s.username || s.userId} \`${short}\``;
  });

  const session = getSession(groupId);

  return {
    text: (
      `📋 *${session?.label || "Wallet Collection"}*\n` +
      `Total: *${total}* wallets\n` +
      (pages > 1 ? `Page ${page + 1}/${pages}\n` : "") +
      `\`${"─".repeat(28)}\`\n` +
      lines.join("\n")
    ),
    total,
    pages,
    page,
  };
}
