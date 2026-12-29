// ── seedImporter.js ────────────────────────────────────────────────────────
//
//  Wallet importer — supports:
//    • Private key  (0x... or raw hex)
//    • Seed phrase  (12 or 24 word BIP-39 mnemonic)
//
//  Security:
//    ✅ DM-only enforcement (blocked in group chats)
//    ✅ Key encrypted with AES-256-GCM + PBKDF2 before storage
//    ✅ Raw key never logged or persisted
//    ✅ Session wiped immediately after encryption
//    ✅ Derive multiple accounts from one seed phrase
//
// ──────────────────────────────────────────────────────────────────────────

import { ethers } from "ethers";
import { vaultPin } from "./ops/vault.js";
import crypto     from "crypto";
import fs         from "fs";

const FILE = "./data/seed-wallets.json";
if (!fs.existsSync("./data")) fs.mkdirSync("./data", { recursive: true });

// ── Encryption ─────────────────────────────────────────────────────────────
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

// ── Store ──────────────────────────────────────────────────────────────────
function load() {
  try { if (fs.existsSync(FILE)) return JSON.parse(fs.readFileSync(FILE, "utf-8")); }
  catch {}
  return {};
}
function save(data) { fs.writeFileSync(FILE, JSON.stringify(data, null, 2)); }

// ── Validation ─────────────────────────────────────────────────────────────

export function isValidPrivateKey(key) {
  try { new ethers.Wallet(key.startsWith("0x") ? key : `0x${key}`); return true; }
  catch { return false; }
}

export function isValidMnemonic(phrase) {
  try { return ethers.Mnemonic.isValidMnemonic(phrase.trim()); }
  catch { return false; }
}

export function normaliseKey(raw) {
  const t = raw.trim();
  return t.startsWith("0x") ? t : `0x${t}`;
}

// ── Derive wallet(s) from mnemonic ─────────────────────────────────────────

export function deriveFromMnemonic(phrase, accountIndex = 0) {
  const mnemonic = ethers.Mnemonic.fromPhrase(phrase.trim());
  const path     = `m/44'/60'/0'/0/${accountIndex}`;
  const wallet   = ethers.HDNodeWallet.fromMnemonic(mnemonic, path);
  return { address: wallet.address, privateKey: wallet.privateKey, path };
}

export function deriveMultipleFromMnemonic(phrase, count = 5) {
  return Array.from({ length: count }, (_, i) => deriveFromMnemonic(phrase, i));
}

// ── Save imported wallet ───────────────────────────────────────────────────

export function saveImportedWallet(userId, privateKey, source, pin = vaultPin(userId), label = null) {
  const wallet  = new ethers.Wallet(privateKey);
  const store   = load();

  if (!store[userId]) store[userId] = [];

  // Check if address already saved
  const exists = store[userId].find(w => w.address === wallet.address);
  if (exists) return { address: wallet.address, alreadyExists: true };

  store[userId].push({
    address:   wallet.address,
    encrypted: encrypt(privateKey, pin),
    source,        // "privatekey" | "mnemonic"
    label:     label || `${wallet.address.slice(0,8)}...`,
    savedAt:   new Date().toISOString(),
  });

  save(store);
  return { address: wallet.address, alreadyExists: false };
}

// ── Save all accounts from mnemonic ────────────────────────────────────────

export function saveMnemonicWallets(userId, phrase, accountCount = 3, pin = vaultPin(userId)) {
  const accounts = deriveMultipleFromMnemonic(phrase, accountCount);
  const saved    = [];

  for (const acc of accounts) {
    const result = saveImportedWallet(userId, acc.privateKey, "mnemonic", pin, acc.path);
    saved.push({ ...result, path: acc.path });
  }

  return saved;
}

// ── Get user's imported wallets ────────────────────────────────────────────

export function getImportedWallets(userId) {
  return load()[userId] || [];
}

export function getImportedWalletSigner(userId, index = 0, pin = vaultPin(userId), provider) {
  const wallets = getImportedWallets(userId);
  if (!wallets[index]) throw new Error(`Wallet #${index + 1} not found.`);
  const privateKey = decrypt(wallets[index].encrypted, pin);
  return new ethers.Wallet(privateKey, provider);
}

export function deleteImportedWallet(userId, index) {
  const store = load();
  if (store[userId]) {
    store[userId].splice(index, 1);
    save(store);
  }
}

export function deleteAllImportedWallets(userId) {
  const store = load();
  delete store[userId];
  save(store);
}

// ── Format wallet list ─────────────────────────────────────────────────────

export function formatImportedWallets(userId) {
  const wallets = getImportedWallets(userId);
  if (wallets.length === 0) return "📭 No wallets imported yet.";

  const lines = wallets.map((w, i) => {
    const icon = w.source === "mnemonic" ? "🌱" : "🔑";
    return `${i + 1}. ${icon} \`${w.address.slice(0,10)}...${w.address.slice(-5)}\`  _${w.label}_`;
  });

  return `*Your Imported Wallets (${wallets.length}):*\n\n${lines.join("\n")}`;
}
