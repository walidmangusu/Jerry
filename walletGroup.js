// ── walletGroup.js ─────────────────────────────────────────────────────────
//
//  Wallet group management
//  Each user has named groups (default: "main")
//  Each group holds multiple wallets (address + encrypted key)
//
// ──────────────────────────────────────────────────────────────────────────

import { ethers } from "ethers";
import crypto     from "crypto";
import fs         from "fs";
import { vaultPin } from "./ops/vault.js";

const FILE = "./data/wallet-groups.json";
if (!fs.existsSync("./data")) fs.mkdirSync("./data", { recursive: true });

// ── Encryption (same scheme as walletManager.js) ───────────────────────────
const ALG = "aes-256-gcm";

function deriveKey(pin, salt) {
  return crypto.pbkdf2Sync(pin, salt, 200_000, 32, "sha256");
}

function encrypt(text, pin) {
  const salt   = crypto.randomBytes(16);
  const iv     = crypto.randomBytes(12);
  const key    = deriveKey(pin, salt);
  const cipher = crypto.createCipheriv(ALG, key, iv);
  const enc    = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return {
    salt: salt.toString("hex"),
    iv:   iv.toString("hex"),
    tag:  cipher.getAuthTag().toString("hex"),
    data: enc.toString("hex"),
  };
}

function decrypt(stored, pin) {
  const key = deriveKey(pin, Buffer.from(stored.salt, "hex"));
  const d   = crypto.createDecipheriv(ALG, key, Buffer.from(stored.iv, "hex"));
  d.setAuthTag(Buffer.from(stored.tag, "hex"));
  return d.update(stored.data, "hex", "utf8") + d.final("utf8");
}

// ── Load / Save ────────────────────────────────────────────────────────────
function load() {
  try {
    if (fs.existsSync(FILE)) return JSON.parse(fs.readFileSync(FILE, "utf-8"));
  } catch {}
  return {};
}

function save(store) { fs.writeFileSync(FILE, JSON.stringify(store, null, 2)); }

function getUserGroups(userId) {
  const store = load();
  if (!store[userId]) store[userId] = { main: [] };
  return store[userId];
}

// ── Public API ─────────────────────────────────────────────────────────────

/**
 * Generate N new wallets and add to group
 */
export function generateWallets(userId, groupName = "main", count = 1, pin = vaultPin(userId)) {
  const store  = load();
  if (!store[userId]) store[userId] = {};
  if (!store[userId][groupName]) store[userId][groupName] = [];

  const created = [];
  for (let i = 0; i < count; i++) {
    const w = ethers.Wallet.createRandom();
    store[userId][groupName].push({
      address:   w.address,
      encrypted: encrypt(w.privateKey, pin),
      createdAt: new Date().toISOString(),
    });
    created.push(w.address);
  }
  save(store);
  return created;
}

/**
 * Get all wallets in a group (addresses only — no keys)
 */
export function getWalletGroup(userId, groupName = "main") {
  return getUserGroups(userId)[groupName] || [];
}

/**
 * Get all group names for a user
 */
export function getGroupNames(userId) {
  return Object.keys(getUserGroups(userId));
}

/**
 * Get signer for wallet at index in group
 */
export function getWalletSigner(userId, groupName = "main", index = 0, pin = vaultPin(userId), provider) {
  const group = getWalletGroup(userId, groupName);
  if (!group[index]) throw new Error(`Wallet #${index + 1} not found in group "${groupName}"`);
  const privateKey = decrypt(group[index].encrypted, pin);
  return new ethers.Wallet(privateKey, provider);
}

/**
 * Get multiple signers (for spam)
 */
export function getMultipleSigners(userId, groupName = "main", count = 1, pin = vaultPin(userId), provider) {
  const group = getWalletGroup(userId, groupName);
  const actual = Math.min(count, group.length);
  return Array.from({ length: actual }, (_, i) => getWalletSigner(userId, groupName, i, pin, provider));
}

/**
 * Delete all wallets in group
 */
export function deleteGroup(userId, groupName = "main") {
  const store = load();
  if (store[userId]) { store[userId][groupName] = []; save(store); }
}

/**
 * Delete wallet at index
 */
export function deleteWalletAt(userId, groupName = "main", index) {
  const store = load();
  if (store[userId]?.[groupName]) {
    store[userId][groupName].splice(index, 1);
    save(store);
  }
}

/**
 * Import private key into group
 */
export function importWallet(userId, privateKey, groupName = "main", pin = vaultPin(userId)) {
  const w     = new ethers.Wallet(privateKey);
  const store = load();
  if (!store[userId]) store[userId] = {};
  if (!store[userId][groupName]) store[userId][groupName] = [];
  store[userId][groupName].push({
    address:   w.address,
    encrypted: encrypt(privateKey, pin),
    createdAt: new Date().toISOString(),
  });
  save(store);
  return w.address;
}

/**
 * Export wallets as plain text (for download — admin use)
 */
export function exportGroupText(userId, groupName = "main", pin = vaultPin(userId)) {
  const group = getWalletGroup(userId, groupName);
  return group.map((w, i) => {
    try {
      const key = decrypt(w.encrypted, pin);
      return `${i + 1}. ${w.address} | ${key}`;
    } catch {
      return `${i + 1}. ${w.address} | [decrypt failed]`;
    }
  }).join("\n");
}

/**
 * Format wallet list for Telegram display (matches video layout)
 */
export async function formatWalletList(userId, groupName = "main", provider = null) {
  const group = getWalletGroup(userId, groupName);
  if (group.length === 0) return "📭 No wallets in this group.";

  const lines = await Promise.all(
    group.map(async (w, i) => {
      let bal = "0.00000000";
      if (provider) {
        try {
          const b = await provider.getBalance(w.address);
          bal = parseFloat(ethers.formatEther(b)).toFixed(8);
        } catch {}
      }
      const short = `${w.address.slice(0, 6)}....${w.address.slice(-5)}`;
      return `${i + 1}. \`${short}\` ${bal} ETH`;
    })
  );

  return `*Your Wallet Addresses:*\n\`\`\`\n${lines.join("\n")}\n\`\`\``;
}
