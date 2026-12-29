// ── telegram.js ────────────────────────────────────────────────────────────
//
//  Jerry Bot v3 — Full Contract Interactor
//
//  Features:
//    ✅ Full dashboard with inline keyboard
//    ✅ Private key wallet import
//    ✅ Seed phrase wallet import (BIP-39, multi-account)
//    ✅ Trigger types: instant / time / block / mempool
//    ✅ Task manager (create, view, stop, stop all)
//    ✅ Share Config
//    ✅ Wallet Tracker (Etherscan multi-chain)
//    ✅ Group Wallet Collector
//    ✅ Fee chart, OpenSea mint, Flashbot
//
// ──────────────────────────────────────────────────────────────────────────

import TelegramBot from "node-telegram-bot-api";
import { parseEther } from "ethers";
import { vaultPin, vaultSecret } from "./ops/vault.js";
import { log, trackError, installGlobalHandlers, setAdminNotifier } from "./ops/logger.js";
import { startHealthServer, recordUpdate, recordError } from "./ops/health.js";
import { scheduleBackups } from "./ops/backup.js";
import { rateLimited, checkSpend, recordSpend } from "./ops/limits.js";
import { track as trackEvent, summary as analyticsSummary } from "./ops/analytics.js";
import { askAI } from "./ops/aiGuard.js";
import { PRIVACY_TEXT, TERMS_TEXT, eraseUser, describeUserData } from "./ops/legal.js";
import {
  hasAccess, accessInfo, startTrial, redeemCode, verifyPayment,
  generateCode, formatPlans, PLANS, isAdmin as isAdminAC,
} from "./accessControl.js";
import { getMultipleSigners } from "./walletGroup.js";
import { helpText, registerCommandMenu, isFirstVisit } from "./commands.js";
import { getFreeMints, formatFreeMintsText, extractMintUrl, analyzeMintUrl } from "./ops/freeMints.js";
import { extractAddress, isSlugOnlyOpenSeaLink, parseQty } from "./mintSetup.js";

import { getConfig, updateConfig, resetConfig, formatConfig } from "./config.js";
import {
  generateWallets, getWalletGroup, getGroupNames,
  importWallet, exportGroupText, deleteGroup, formatWalletList,
} from "./walletGroup.js";
import {
  mainKeyboard, chainKeyboard, rpcKeyboard, fireTxKeyboard,
  triggerTypeKeyboard, tasksKeyboard, taskInfoKeyboard,
  walletGroupKeyboard, walletManagerKeyboard, myWalletsKeyboard,
  myWalletInfoKeyboard, fundsKeyboard, backKeyboard, openseaQtyKeyboard,
} from "./keyboards.js";
import {
  generateFeeChart, fireTransactions, buildOpenSeaMint, prepareTurbo, fireTurbo,
  formatTxStatus, getProvider,
} from "./txEngine.js";
import {
  startTracking, stopTracking, stopAllTracking, getUserTrackers,
  fetchRecentTxns, fetchBalance, formatTx, formatWalletSummary,
  restoreTrackers, SUPPORTED_CHAINS, CHAINS,
} from "./tracker.js";
import {
  openSession, closeSession, isSessionOpen, getSession,
  submitWallet, getSubmissions, clearSubmissions,
  exportCSV, exportAddressesOnly, formatSubmissions,
  isEVM, isSol,
} from "./groupCollector.js";
import {
  isValidPrivateKey, isValidMnemonic, normaliseKey,
  deriveMultipleFromMnemonic, saveImportedWallet, saveMnemonicWallets,
  getImportedWallets, getImportedWalletSigner,
  deleteImportedWallet, deleteAllImportedWallets, formatImportedWallets,
} from "./seedImporter.js";
import {
  createTask, getUserTasks, stopTask, stopAllTasks,
  scheduleTask, formatTaskList, TRIGGER_TYPES,
} from "./taskManager.js";

// ── State ──────────────────────────────────────────────────────────────────
const awaitInput = new Map(); // userId → { field, extra }

// ── Helpers ────────────────────────────────────────────────────────────────
function isAdmin(userId) {
  return (process.env.ADMIN_IDS || "").split(",").map(s => s.trim()).includes(String(userId));
}

function isDM(msg) { return msg.chat.type === "private"; }

function trackerListKeyboard(trackers) {
  const rows = trackers.map(t => {
    const cfg   = CHAINS[t.chain] || CHAINS.eth;
    const short = `${t.address.slice(0,8)}...${t.address.slice(-4)}`;
    return [{ text: `${cfg.color} ${short} [${t.chain.toUpperCase()}]`, callback_data: `ti_${t.address}_${t.chain}` }];
  });
  return {
    inline_keyboard: [
      ...rows,
      [{ text: "🗑 Stop All", callback_data: "tracker_stop_all" }],
      [{ text: "← Back",      callback_data: "back_main"        }],
    ],
  };
}

function collectorKeyboard(groupId) {
  const open = isSessionOpen(groupId);
  const rows = open ? [
    [
      { text: "📋 View Submissions", callback_data: `col_view_${groupId}` },
      { text: "⬇️ Export CSV",       callback_data: `col_csv_${groupId}`  },
    ],
    [
      { text: "📝 Addresses Only",   callback_data: `col_addrs_${groupId}` },
      { text: "🗑 Clear All",        callback_data: `col_clear_${groupId}` },
    ],
    [{ text: "🔴 Stop Collection",   callback_data: `col_stop_${groupId}`  }],
  ] : [
    [{ text: "🟢 Start Collection",  callback_data: `col_start_${groupId}` }],
  ];
  return { inline_keyboard: [...rows, [{ text: "← Back", callback_data: "back_main" }]] };
}

// ── Share config text ──────────────────────────────────────────────────────
function buildShareConfig(cfg) {
  return (
    `📤 *Shared Config — Jerry Bot*\n\n` +
    `\`\`\`\n` +
    `Chain:        ${cfg.chain}\n` +
    `CA:           ${cfg.ca || "Not set"}\n` +
    `Params:       ${cfg.params || "Not set"}\n` +
    `Payable:      ${cfg.payable} ETH\n` +
    `Minting Gwei: ${cfg.mintingGwei}\n` +
    `Priority:     ${cfg.priorityGwei}\n` +
    `Gas Limit:    ${cfg.gasLimit}\n` +
    `Spam:         ${cfg.spamTxs} txs\n` +
    `Delay:        ${cfg.delayMs}ms\n` +
    `Trigger:      ${cfg.triggerType || "instant"}\n` +
    `FB Retries:   ${cfg.fbRetries ? "On" : "Off"}\n` +
    `\`\`\``
  );
}

// ──────────────────────────────────────────────────────────────────────────
// ── BOT START ─────────────────────────────────────────────────────────────
// ──────────────────────────────────────────────────────────────────────────
export function startTelegramBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) { console.warn("⚠️  TELEGRAM_BOT_TOKEN not set"); return; }

  vaultSecret();                       // fail fast if VAULT_SECRET is weak/missing
  installGlobalHandlers();
  startHealthServer();
  scheduleBackups();

  const bot = new TelegramBot(token, { polling: true });
  console.log("✅ Jerry Contract Interactor v4 is live");
  for (const id of (process.env.ADMIN_IDS || "").split(",").map(x => x.trim()).filter(Boolean)) {
    // admin error alerts (best effort)
    setAdminNotifier((m) => bot.sendMessage(id, m).catch(() => {}));
  }

  registerCommandMenu(bot, (process.env.ADMIN_IDS || "").split(",").map(x => x.trim()).filter(Boolean));

  // ── Access gate + rate limit + error tracking around every handler ─────
  const OPEN_CMDS = /start|stop|clear|help|plans|redeem|pay|trial|privacy|terms|mydata|deletedata|freemints|opensea|magiceden|etherscan|mint|mywallet|collect|submit/;
  const gateText = () => `🔐 *Access required*\n\nUse one of:\n• /trial — free 3-day trial\n• /redeem CODE — redeem an access code\n• /pay — pay with ETH\n\n${formatPlans()}`;
  const miniAppButton = () => {
    const url = (process.env.MINI_APP_URL || "").trim();
    return url
      ? { text: "🔥 Open Live Free Mints", web_app: { url } }
      : { text: "🔥 OpenSea Drops", url: "https://opensea.io/drops" };
  };
  const guard = (exempt, cb) => async (msg, extra) => {
    const t0 = Date.now();
    try {
      const uid = String(msg.from?.id);
      if (rateLimited(uid)) return;
      if (!exempt && !hasAccess(uid)) return bot.sendMessage(msg.chat?.id ?? msg.message?.chat.id, gateText(), { parse_mode: "Markdown" });
      await cb(msg, extra);
    } catch (e) { recordError(); trackError(e, { handler: "command" }); }
    finally { recordUpdate(Date.now() - t0); }
  };
  const _onText = bot.onText.bind(bot);
  bot.onText = (re, cb) => _onText(re, guard(OPEN_CMDS.test(re.source), cb));
  const _on = bot.on.bind(bot);
  bot.on = (ev, cb) => {
    if (ev === "callback_query") {
      return _on(ev, async (q) => {
        const t0 = Date.now();
        try {
          const uid = String(q.from.id);
          if (rateLimited(uid)) return bot.answerCallbackQuery(q.id).catch(() => {});
          if (!hasAccess(uid) && !/^(back_main)$/.test(q.data || "")) {
            await bot.answerCallbackQuery(q.id, { text: "Access required — use /trial, /redeem or /pay", show_alert: true }).catch(() => {});
            return;
          }
          await cb(q);
        } catch (e) { recordError(); trackError(e, { handler: "callback" }); }
        finally { recordUpdate(Date.now() - t0); }
      });
    }
    if (ev === "message") {
      return _on(ev, async (m) => { try { await cb(m); } catch (e) { recordError(); trackError(e, { handler: "message" }); } });
    }
    return _on(ev, cb);
  };

  // Restore persisted trackers on startup
  restoreTrackers((chatId, msg) => {
    const cfg = getConfig(String(chatId));
    if (cfg?.paused) return;
    bot.sendMessage(chatId, msg, { parse_mode: "Markdown", disable_web_page_preview: false });
  });

  // ──────────────────────────────────────────────────────────────────────
  // ── COMMANDS ──────────────────────────────────────────────────────────
  // ──────────────────────────────────────────────────────────────────────

  // ── Access / legal / AI / admin commands ──────────────────────────────
  bot.onText(/^\/help/, (msg) => bot.sendMessage(msg.chat.id, helpText(isAdminAC(msg.from.id))));
  bot.onText(/^\/stop(?:\s|$)/, (msg) => {
    const uid = String(msg.from.id);
    awaitInput.delete(uid);
    updateConfig(uid, { paused: true });
    return bot.sendMessage(msg.chat.id, "⏸ Jerry is paused. Alerts are muted.\nUse /start anytime to resume.");
  });
  bot.onText(/^\/clear(?:\s|$)/, (msg) => {
    const uid = String(msg.from.id);
    awaitInput.delete(uid);
    return bot.sendMessage(msg.chat.id, "🧹 Conversation state cleared. Send /start for the dashboard or /help for commands.");
  });
  bot.onText(/^\/freemints/, async (msg) => {
    await bot.sendChatAction(msg.chat.id, "typing");
    const data = await getFreeMints();
    return bot.sendMessage(msg.chat.id, formatFreeMintsText(data, 10), {
      disable_web_page_preview: true,
      reply_markup: {
        inline_keyboard: [
          [miniAppButton()],
          [{ text: "🌊 Browse OpenSea Drops", url: "https://opensea.io/drops" }],
        ],
      },
    });
  });
  bot.onText(/^\/magiceden/, (msg) => {
    return bot.sendMessage(msg.chat.id, "🪄 Magic Eden Marketplace\nExplore NFT drops and listings across chains.", {
      reply_markup: {
        inline_keyboard: [[{ text: "Open Magic Eden ↗", url: "https://magiceden.io/" }]],
      },
    });
  });
  bot.onText(/^\/etherscan(?:\s+(\S+))?/, (msg, match) => {
    const target = (match?.[1] || "").trim();
    let url = "https://etherscan.io/";
    let label = "Open Etherscan ↗";
    if (/^0x[a-fA-F0-9]{40}$/.test(target)) {
      url = `https://etherscan.io/address/${target}`;
      label = "View Address on Etherscan ↗";
    } else if (/^0x[a-fA-F0-9]{64}$/.test(target)) {
      url = `https://etherscan.io/tx/${target}`;
      label = "View Transaction on Etherscan ↗";
    }
    return bot.sendMessage(msg.chat.id, target ? `🔎 Etherscan: ${target}` : "🔎 Etherscan Block Explorer", {
      reply_markup: {
        inline_keyboard: [[{ text: label, url }]],
      },
    });
  });
  bot.onText(/^\/mint(?:\s+([\s\S]+))?/, async (msg, match) => {
    const raw = (match?.[1] || "").trim();
    if (!raw) {
      return bot.sendMessage(msg.chat.id, "Usage: /mint <url> [wallet]\nExample: /mint https://mint.fun/drop 0xABC...");
    }
    const parts = raw.split(/\s+/);
    const url = parts[0];
    const wallet = parts[1] && (isEVM(parts[1]) || isSol(parts[1])) ? parts[1] : null;
    const analysis = analyzeMintUrl(url, wallet);
    if (!analysis) {
      return bot.sendMessage(msg.chat.id, "❌ Please provide a valid http(s) mint URL.\nExample: /mint https://mint.fun/drop 0xABC...");
    }
    const rows = [[{ text: `Open on ${analysis.platform} ↗`, url: analysis.url }]];
    if (analysis.platform === "OpenSea" && analysis.contract) {
      rows.push([{ text: "⚡ Load into OpenSea Mint", callback_data: `quick_os_${analysis.contract}` }]);
    }
    return bot.sendMessage(msg.chat.id, analysis.text, {
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: rows },
    });
  });
  bot.onText(/^\/mywallet/, (msg) => {
    const uid = String(msg.from.id);
    const groupId = String(msg.chat.id);
    const subs = getSubmissions(groupId);
    const sub = subs.find(s => s.userId === uid);
    const cfg = getConfig(uid);
    const imported = getImportedWallets(uid);
    const lines = ["💼 Your Wallets"];
    if (sub) lines.push(`• Group submission: ${sub.address}`);
    if (cfg.submittedWallet) lines.push(`• Saved wallet: ${cfg.submittedWallet}`);
    if (imported.length) {
      lines.push(`• Imported (${imported.length}):`);
      for (const w of imported.slice(0, 5)) lines.push(`  - ${w.address}`);
    }
    if (lines.length === 1) {
      lines.push("No wallet submitted yet.\nUse /collect 0xYourWalletHere or /submit 0xYourWalletHere.");
    }
    return bot.sendMessage(msg.chat.id, lines.join("\n"));
  });
  bot.onText(/^\/wallets(?:\s|$)/, async (msg) => {
    const userId = String(msg.from.id);
    const chatId = msg.chat.id;
    const groupId = String(chatId);
    if (!isAdmin(userId)) return bot.sendMessage(chatId, "🔒 Admin only.");
    const { text } = formatSubmissions(groupId);
    return bot.sendMessage(chatId, text, { parse_mode: "Markdown", reply_markup: collectorKeyboard(groupId) });
  });
  bot.onText(/^\/trial/, async (msg) => {
    const r = startTrial(String(msg.from.id)); trackEvent("trial", msg.from.id);
    return bot.sendMessage(msg.chat.id, r.ok ? "✅ 3-day trial activated! Use /start." : `❌ ${r.reason}`);
  });
  bot.onText(/^\/plans/, (msg) => bot.sendMessage(msg.chat.id, `💳 *Plans*\n\n${formatPlans()}\n\nPay: /pay`, { parse_mode: "Markdown" }));
  bot.onText(/^\/pay/, (msg) => {
    const w = process.env.PAYMENT_WALLET_ADDRESS;
    if (!w) return bot.sendMessage(msg.chat.id, "Payments are not configured yet.");
    return bot.sendMessage(msg.chat.id, `💳 Send ETH (Ethereum mainnet) to:\n\`${w}\`\n\n${formatPlans()}\n\nThen: /verify 0xYourTxHash`, { parse_mode: "Markdown" });
  });
  bot.onText(/^\/verify(?:\s+(\S+))?/, guard(true, async (msg, m) => {
    const r = await verifyPayment(String(msg.from.id), m?.[1]); trackEvent("payment_verify", msg.from.id);
    return bot.sendMessage(msg.chat.id, r.ok ? `✅ ${PLANS[r.plan].label} activated!` : `❌ ${r.reason}`);
  }));
  bot.onText(/^\/redeem(?:\s+(\S+))?/, guard(true, async (msg, m) => {
    const r = redeemCode(String(msg.from.id), m?.[1]); trackEvent("redeem", msg.from.id);
    return bot.sendMessage(msg.chat.id, r.ok ? `✅ ${PLANS[r.plan].label} access activated!` : `❌ ${r.reason}`);
  }));
  bot.onText(/^\/gencode(?:\s+(\w+))?/, guard(true, async (msg, m) => {
    if (!isAdminAC(msg.from.id)) return;
    const plan = (m?.[1] || "basic").toLowerCase();
    if (!PLANS[plan]) return bot.sendMessage(msg.chat.id, `Plans: ${Object.keys(PLANS).join(", ")}`);
    return bot.sendMessage(msg.chat.id, `🎟 Code: \`${generateCode(plan, String(msg.from.id))}\` (${plan})`, { parse_mode: "Markdown" });
  }));
  bot.onText(/^\/privacy/, (msg) => bot.sendMessage(msg.chat.id, PRIVACY_TEXT, { parse_mode: "Markdown" }));
  bot.onText(/^\/terms/, (msg) => bot.sendMessage(msg.chat.id, TERMS_TEXT, { parse_mode: "Markdown" }));
  bot.onText(/^\/mydata/, (msg) => {
    const d = describeUserData(String(msg.from.id)); const a = accessInfo(String(msg.from.id));
    return bot.sendMessage(msg.chat.id, `🗂 *Data we hold about you*\n${Object.entries(d).map(([k, v]) => `• ${k}: ${v}`).join("\n") || "• (nothing yet)"}\n${a ? `• access: ${a.plan}` : ""}`, { parse_mode: "Markdown" });
  });
  bot.onText(/^\/deletedata(?:\s+(\S+))?/, guard(true, async (msg, m) => {
    const uid = String(msg.from.id);
    if (m?.[1] !== "CONFIRM") return bot.sendMessage(msg.chat.id, "⚠️ This permanently deletes ALL your Jerry data (settings, wallets, trackers, access).\nSend `/deletedata CONFIRM` to proceed.", { parse_mode: "Markdown" });
    for (const t of getUserTrackers(uid)) { try { stopTracking(uid, t.address, t.chain); } catch {} }
    try { stopAllTasks(uid); } catch {}
    const files = eraseUser(uid); trackEvent("account_deleted");
    return bot.sendMessage(msg.chat.id, `🗑 Done. Removed your data from ${files.length} store(s). Backups rotate out within ~14 days.`);
  }));
  bot.onText(/^\/ask(?:\s+([\s\S]+))?/, async (msg, m) => {
    await bot.sendChatAction(msg.chat.id, "typing");
    const r = await askAI(String(msg.from.id), m?.[1] || ""); trackEvent("ai_ask", msg.from.id);
    return bot.sendMessage(msg.chat.id, r.text);
  });
  bot.onText(/^\/stats/, (msg) => {
    if (!isAdminAC(msg.from.id)) return;
    return bot.sendMessage(msg.chat.id, "```\n" + JSON.stringify(analyticsSummary(7), null, 1) + "\n```", { parse_mode: "Markdown" });
  });

  bot.onText(/\/start/, async (msg) => {
    trackEvent("start", msg.from.id);
    const userId = String(msg.from.id);
    updateConfig(userId, { paused: false });
    // New users (or anyone without access yet) get the full command guide first
    if (isFirstVisit(userId) || !hasAccess(userId)) {
      await bot.sendMessage(msg.chat.id, `👋 Welcome to Jerry!\n\n${helpText(isAdminAC(userId))}`);
      if (!hasAccess(userId)) return bot.sendMessage(msg.chat.id, gateText(), { parse_mode: "Markdown" });
    }
    const cfg    = getConfig(userId);
    await bot.sendMessage(msg.chat.id, formatConfig(cfg), {
      parse_mode: "Markdown", reply_markup: mainKeyboard(cfg),
    });
  });

  bot.onText(/\/reset/, async (msg) => {
    const userId = String(msg.from.id);
    resetConfig(userId);
    await bot.sendMessage(msg.chat.id, "✅ All settings reset.", {
      reply_markup: mainKeyboard(getConfig(userId)),
    });
  });

  bot.onText(/\/feechart/, async (msg) => {
    const cfg   = getConfig(String(msg.from.id));
    await bot.sendChatAction(msg.chat.id, "typing");
    const chart = await generateFeeChart(cfg.chain, cfg.gasLimit);
    await bot.sendMessage(msg.chat.id, chart, { parse_mode: "Markdown", reply_markup: backKeyboard });
  });

  // ── OpenSea / CA mint setup (shared by /opensea and the dashboard button) ──
  const recipientFor = (userId, cfg) =>
    cfg.mintRecipient || getImportedWallets(userId)[0]?.address || getWalletGroup(userId, cfg.walletGroup)[0]?.address || null;

  async function runMintSetup(chatId, userId, text, qty = 1) {
    if (isSlugOnlyOpenSeaLink(text)) {
      return bot.sendMessage(chatId, "ℹ️ That OpenSea link only has the collection *name*, not the contract address.\nOpen the collection → *Details* → copy the *Contract Address* and send it here.", { parse_mode: "Markdown" });
    }
    const ca = extractAddress(text);
    if (!ca) return bot.sendMessage(chatId, "❌ I couldn't find a contract address (0x…). Send the CA or an OpenSea item link containing it.");
    await bot.sendChatAction(chatId, "typing");
    const cfg0 = getConfig(userId);
    const r = await buildOpenSeaMint(ca, qty, { chain: cfg0.chain === "ETH-FLASHBOT" ? "ETH" : cfg0.chain, recipient: recipientFor(userId, cfg0) });
    const { name, warnings = [], mintFn, ...patch } = r;
    if (mintFn) updateConfig(userId, { ...patch, ca, module: "OpenSea" });
    else updateConfig(userId, { ca, module: "OpenSea" });
    trackEvent("opensea_setup", userId);
    const lines = [
      `✅ *Mint setup ready*`,
      `📋 CA: \`${ca}\``,
      name ? `🏷 Collection: ${String(name).replace(/[_*`\[]/g, "\\$&")}` : null,
      `🔧 Detected function: ${mintFn ? `\`${mintFn}\`` : "none"}`,
      `🧁 Quantity: ${qty}`,
      `💸 Payable: ${r.payable} ETH`,
      ...warnings.map(w => `⚠️ ${w}`),
      "", "_Auto-detected from contract bytecode — verify on the block explorer before firing._",
      "Pick a quantity, then 🚀 Fire Tx (add wallets via 💼 My Wallets first).",
    ].filter(x => x !== null).join("\n");
    return bot.sendMessage(chatId, lines, { parse_mode: "Markdown", reply_markup: openseaQtyKeyboard(qty) });
  }

  bot.onText(/\/opensea(.*)/, async (msg, match) => {
    const userId = String(msg.from.id);
    const raw    = (match?.[1] || "").trim();
    if (!raw) {
      return bot.sendMessage(msg.chat.id,
        "🌊 OpenSea Hub\nOpen OpenSea or load a mint directly with:\n/opensea <0xContractOrUrl> [qty]",
        {
          reply_markup: {
            inline_keyboard: [
              [miniAppButton()],
              [
                { text: "Open OpenSea ↗", url: "https://opensea.io/" },
                { text: "OpenSea Drops ↗", url: "https://opensea.io/drops" },
              ],
            ],
          },
        });
    }
    if (!hasAccess(userId)) return bot.sendMessage(msg.chat.id, gateText(), { parse_mode: "Markdown" });
    const parts = raw.split(/\s+/);
    const first = parts[0];
    const qty   = parseQty(parts[1]);
    if (!extractAddress(first) && !isSlugOnlyOpenSeaLink(first) && /^https?:\/\//i.test(first)) {
      const analysis = analyzeMintUrl(first);
      if (analysis) {
        return bot.sendMessage(msg.chat.id, analysis.text, {
          disable_web_page_preview: true,
          reply_markup: { inline_keyboard: [[{ text: "Open on OpenSea ↗", url: analysis.url }], [miniAppButton()]] },
        });
      }
    }
    return runMintSetup(msg.chat.id, userId, first, qty);
  });

  bot.onText(/\/export/, async (msg) => {
    const userId = String(msg.from.id);
    const chatId = msg.chat.id;
    const groupId = String(chatId);
    const subs = getSubmissions(groupId);
    if (isAdmin(userId) && subs.length > 0) {
      const csv = exportCSV(groupId);
      return bot.sendDocument(chatId, Buffer.from(csv), {},
        { filename: `collected-wallets-${Date.now()}.csv`, contentType: "text/csv" });
    }
    const cfg  = getConfig(userId);
    const text = exportGroupText(userId, cfg.walletGroup);
    if (!text) return bot.sendMessage(chatId, "No wallets to export.");
    await bot.sendDocument(chatId, Buffer.from(text), {},
      { filename: `wallets-${Date.now()}.txt`, contentType: "text/plain" });
  });

  bot.onText(/\/template/, async (msg) => {
    await bot.sendMessage(msg.chat.id, `📋 *Config Templates*`, {
      parse_mode: "Markdown",
      reply_markup: {
        inline_keyboard: [
          [{ text: "⟠ OpenSea Default — ETH 2gwei 200k",   callback_data: "apply_template_0" }],
          [{ text: "⚡ Fast Flashbot  — ETH-FB 5gwei 350k", callback_data: "apply_template_1" }],
          [{ text: "🔵 Base Cheap    — BASE 0.01gwei 150k", callback_data: "apply_template_2" }],
          [{ text: "← Back",                                callback_data: "back_main"        }],
        ],
      },
    });
  });

  // ── Wallet tracker commands ────────────────────────────────────────────
  bot.onText(/\/track(.*)/, async (msg, match) => {
    const userId  = String(msg.from.id);
    const chatId  = msg.chat.id;
    const parts   = match[1].trim().split(/\s+/);
    const address = parts[0]; const chain = (parts[1] || "eth").toLowerCase();
    if (!address || !isEVM(address)) {
      return bot.sendMessage(chatId, `❌ Usage: \`/track 0xAddress [chain]\`\nChains: ${SUPPORTED_CHAINS.join(", ")}`, { parse_mode: "Markdown" });
    }
    if (!SUPPORTED_CHAINS.includes(chain)) {
      return bot.sendMessage(chatId, `❌ Unsupported chain. Use: ${SUPPORTED_CHAINS.join(", ")}`);
    }
    await bot.sendChatAction(chatId, "typing");
    const result = await startTracking({
      userId, chatId, address, chain,
      label: `${address.slice(0,8)}...${address.slice(-4)}`,
      onNewTx: (txMsg) => bot.sendMessage(chatId, txMsg, {
        parse_mode: "Markdown", disable_web_page_preview: false,
        reply_markup: { inline_keyboard: [[{ text: "← Dashboard", callback_data: "back_main" }]] },
      }),
    });
    if (result.alreadyTracking) return bot.sendMessage(chatId, `ℹ️ Already tracking \`${address}\``, { parse_mode: "Markdown" });
    const cfg     = CHAINS[chain];
    const balance = await fetchBalance(address, chain);
    await bot.sendMessage(chatId,
      `✅ *Tracking Started!*\n\n${cfg.color} *${cfg.name}*\n📍 \`${address}\`\n💰 *${balance ?? "N/A"} ${cfg.symbol}*\n\n🔔 Alerts every new tx · polls 30s`,
      { parse_mode: "Markdown",
        reply_markup: { inline_keyboard: [
          [{ text: "📋 Recent Txns",   callback_data: `txns_${address}_${chain}` }],
          [{ text: "🗑 Stop Tracking", callback_data: `untrack_${address}_${chain}` }],
          [{ text: "← Dashboard",     callback_data: "back_main" }],
        ]},
      });
  });

  bot.onText(/\/untrack(.*)/, (msg, match) => {
    const userId = String(msg.from.id);
    const parts  = match[1].trim().split(/\s+/);
    const address = parts[0]; const chain = (parts[1] || "eth").toLowerCase();
    if (!address) return bot.sendMessage(msg.chat.id, `Usage: \`/untrack 0xAddress [chain]\``, { parse_mode: "Markdown" });
    stopTracking(userId, address, chain);
    bot.sendMessage(msg.chat.id, `✅ Stopped tracking \`${address}\` on ${chain.toUpperCase()}`, { parse_mode: "Markdown" });
  });

  bot.onText(/\/trackers/, (msg) => {
    const userId   = String(msg.from.id);
    const trackers = getUserTrackers(userId);
    if (trackers.length === 0) return bot.sendMessage(msg.chat.id, `📭 No active trackers.\nUse \`/track 0xAddress [chain]\``, { parse_mode: "Markdown" });
    const lines = trackers.map((t, i) => {
      const c = CHAINS[t.chain] || CHAINS.eth;
      return `${i+1}. ${c.color} \`${t.address.slice(0,10)}...\` [${t.chain.toUpperCase()}]`;
    });
    bot.sendMessage(msg.chat.id, `👁 *Active Trackers (${trackers.length}):*\n\n${lines.join("\n")}`,
      { parse_mode: "Markdown", reply_markup: trackerListKeyboard(trackers) });
  });

  bot.onText(/\/txns(.*)/, async (msg, match) => {
    const parts   = match[1].trim().split(/\s+/);
    const address = parts[0]; const chain = (parts[1] || "eth").toLowerCase();
    if (!address || !isEVM(address)) return bot.sendMessage(msg.chat.id, `Usage: \`/txns 0xAddress [chain]\``, { parse_mode: "Markdown" });
    await bot.sendChatAction(msg.chat.id, "typing");
    const txns = await fetchRecentTxns(address, chain, 5);
    if (!txns?.length) return bot.sendMessage(msg.chat.id, `📭 No transactions found on ${chain.toUpperCase()}.`);
    for (const tx of txns) await bot.sendMessage(msg.chat.id, formatTx(tx, chain), { parse_mode: "Markdown", disable_web_page_preview: true });
    await bot.sendMessage(msg.chat.id, `_Last ${txns.length} txns on ${chain.toUpperCase()}_`,
      { parse_mode: "Markdown",
        reply_markup: { inline_keyboard: [[{ text: "👁 Track Wallet", callback_data: `starttrack_${address}_${chain}` }, { text: "← Dashboard", callback_data: "back_main" }]] } });
  });

  bot.onText(/\/walletinfo(.*)/, async (msg, match) => {
    const parts   = match[1].trim().split(/\s+/);
    const address = parts[0]; const chain = (parts[1] || "eth").toLowerCase();
    if (!address || !isEVM(address)) return bot.sendMessage(msg.chat.id, `Usage: \`/walletinfo 0xAddress [chain]\``, { parse_mode: "Markdown" });
    await bot.sendChatAction(msg.chat.id, "typing");
    const summary = await formatWalletSummary(address, chain);
    bot.sendMessage(msg.chat.id, summary, { parse_mode: "Markdown", disable_web_page_preview: true,
      reply_markup: { inline_keyboard: [
        [{ text: "📋 Recent Txns",  callback_data: `txns_${address}_${chain}` }],
        [{ text: "👁 Track Wallet", callback_data: `starttrack_${address}_${chain}` }],
        [{ text: "← Dashboard",    callback_data: "back_main" }],
      ]},
    });
  });

  // ── Group collector commands ───────────────────────────────────────────
  bot.onText(/\/collect(.*)/, async (msg, match) => {
    const userId   = String(msg.from.id);
    const username = msg.from.username || msg.from.first_name || userId;
    const chatId   = msg.chat.id;
    const groupId  = String(chatId);
    const arg      = (match?.[1] || "").trim();

    // Image 3 behavior: /collect 0xYourWalletHere submits the user's wallet
    if (arg && (isEVM(arg) || isSol(arg))) {
      if (isSessionOpen(groupId)) {
        const result = submitWallet(groupId, userId, username, arg);
        const msgs = {
          ok:      `✅ *Wallet submitted!*\n👤 @${username}\n💼 \`${arg}\``,
          updated: `🔄 *Wallet updated!*\n👤 @${username}\n💼 \`${arg}\``,
          invalid: `❌ Invalid address. Send a valid EVM (0x...) or Solana address.`,
          closed:  `⏸ No active collection session.`,
        };
        return bot.sendMessage(chatId, msgs[result] || `❌ ${result}`, { parse_mode: "Markdown" });
      }
      updateConfig(userId, { submittedWallet: arg });
      return bot.sendMessage(chatId, `✅ *Wallet saved!*\n💼 \`${arg}\`\n\nView anytime with /mywallet.`, { parse_mode: "Markdown" });
    }

    const label = arg || "Wallet Collection";
    if (!isAdmin(userId)) return bot.sendMessage(chatId, "Usage: `/collect 0xYourWalletHere`\n_(Admins can run `/collect [label]` to open a group session.)_", { parse_mode: "Markdown" });
    if (isSessionOpen(groupId)) return bot.sendMessage(chatId, `⚠️ Session already open. Use /stopcollect first.`);
    openSession(groupId, userId, label, "both");
    await bot.sendMessage(chatId,
      `🟢 *Collection OPEN*\n\n📋 *${label}*\n\nMembers submit:\n\`/submit 0xYourAddress\`\n\nBoth EVM ⟠ and Solana ◎ accepted.`,
      { parse_mode: "Markdown" });
  });

  bot.onText(/\/submit(.*)/, async (msg, match) => {
    const userId   = String(msg.from.id);
    const username = msg.from.username || msg.from.first_name || userId;
    const chatId   = msg.chat.id;
    const groupId  = String(chatId);
    const address  = match[1].trim();
    if (!address) return bot.sendMessage(chatId, `Usage: \`/submit 0xYourAddress\``, { parse_mode: "Markdown" });
    const result = submitWallet(groupId, userId, username, address);
    const msgs = {
      ok:      `✅ *Wallet submitted!*\n👤 @${username}\n💼 \`${address}\``,
      updated: `🔄 *Wallet updated!*\n👤 @${username}\n💼 \`${address}\``,
      invalid: `❌ Invalid address. Send a valid EVM (0x...) or Solana address.`,
      closed:  `⏸ No active collection session.`,
    };
    bot.sendMessage(chatId, msgs[result] || `❌ ${result}`, { parse_mode: "Markdown" });
  });

  bot.onText(/\/submissions/, async (msg) => {
    const userId  = String(msg.from.id);
    const chatId  = msg.chat.id;
    const groupId = String(chatId);
    if (!isAdmin(userId)) return bot.sendMessage(chatId, "🔒 Admin only.");
    const { text } = formatSubmissions(groupId);
    await bot.sendMessage(chatId, text, { parse_mode: "Markdown", reply_markup: collectorKeyboard(groupId) });
  });

  bot.onText(/\/stopcollect/, async (msg) => {
    const userId  = String(msg.from.id);
    const chatId  = msg.chat.id;
    const groupId = String(chatId);
    if (!isAdmin(userId)) return bot.sendMessage(chatId, "🔒 Admin only.");
    if (!isSessionOpen(groupId)) return bot.sendMessage(chatId, "No active session.");
    const subs = getSubmissions(groupId);
    closeSession(groupId);
    await bot.sendMessage(chatId, `🔴 *Collection CLOSED*\n\n📊 Total: *${subs.length}* wallets`, { parse_mode: "Markdown" });
  });

  // ──────────────────────────────────────────────────────────────────────
  // ── TEXT INPUT INTERCEPTOR ────────────────────────────────────────────
  // ──────────────────────────────────────────────────────────────────────
  bot.on("message", async (msg) => {
    if (!msg.text || msg.text.startsWith("/")) return;
    const userId  = String(msg.from.id);
    const chatId  = msg.chat.id;
    const pending = awaitInput.get(userId);
    if (!pending) {
      // Auto-detect mint links dropped in chat (matches Image 3)
      const mintUrl = extractMintUrl(msg.text);
      if (mintUrl && !getConfig(userId).paused) {
        const analysis = analyzeMintUrl(mintUrl);
        if (analysis) {
          const rows = [[{ text: `Open on ${analysis.platform} ↗`, url: analysis.url }]];
          if (analysis.platform === "OpenSea" && analysis.contract) {
            rows.push([{ text: "⚡ Load into OpenSea Mint", callback_data: `quick_os_${analysis.contract}` }]);
          }
          await bot.sendMessage(chatId, analysis.text, {
            disable_web_page_preview: true,
            reply_markup: { inline_keyboard: rows },
          });
        }
      }
      return;
    }

    const text = msg.text.trim();
    awaitInput.delete(userId);
    // Secrets must not linger in chat history
    if (pending.field === "import_privkey" || pending.field === "import_seed") {
      bot.deleteMessage(chatId, msg.message_id).catch(() => {});
    }

    if (pending.field === "opensea_ca") {
      const ok = extractAddress(text) && !isSlugOnlyOpenSeaLink(text);
      if (!ok) awaitInput.set(userId, pending);
      return runMintSetup(chatId, userId, text, 1);
    }

    // ── Private key input ────────────────────────────────────────────────
    if (pending.field === "import_privkey") {
      if (!isDM(msg)) return bot.sendMessage(chatId, "🔒 Please use DM to import private keys.");
      const key = normaliseKey(text);
      if (!isValidPrivateKey(key)) return bot.sendMessage(chatId, "❌ Invalid private key. Try again.");
      const result = saveImportedWallet(userId, key, "privatekey", vaultPin(userId));
      if (result.alreadyExists) {
        return bot.sendMessage(chatId, `ℹ️ Wallet already saved:\n\`${result.address}\``, { parse_mode: "Markdown" });
      }
      await bot.sendMessage(chatId,
        `✅ *Private Key Imported!*\n\n📍 Address: \`${result.address}\`\n\nYou now have full access to this wallet from Jerry.`,
        { parse_mode: "Markdown", reply_markup: myWalletsKeyboard(getImportedWallets(userId)) });
      return;
    }

    // ── Seed phrase input ────────────────────────────────────────────────
    if (pending.field === "import_seed") {
      if (!isDM(msg)) return bot.sendMessage(chatId, "🔒 Please use DM to import seed phrases.");
      if (!isValidMnemonic(text)) {
        return bot.sendMessage(chatId,
          `❌ Invalid seed phrase.\n\nMake sure it's 12 or 24 words separated by spaces.`);
      }

      await bot.sendChatAction(chatId, "typing");
      const count   = pending.extra?.accountCount || 3;
      const saved   = saveMnemonicWallets(userId, text, count, vaultPin(userId));
      const newOnes = saved.filter(s => !s.alreadyExists);

      const lines = saved.map((s, i) => {
        const icon = s.alreadyExists ? "ℹ️" : "✅";
        return `${icon} Account ${i}: \`${s.address.slice(0,10)}...${s.address.slice(-6)}\``;
      });

      await bot.sendMessage(chatId,
        `🌱 *Seed Phrase Imported!*\n\n` +
        `*${newOnes.length}* new wallet(s) derived:\n\n${lines.join("\n")}\n\n` +
        `Full access enabled — use \`💼 My Wallets\` to manage them.`,
        { parse_mode: "Markdown", reply_markup: myWalletsKeyboard(getImportedWallets(userId)) });
      return;
    }

    // ── Account count for seed (step 2) ───────────────────────────────
    if (pending.field === "seed_account_count") {
      const count = Math.min(Math.max(parseInt(text) || 1, 1), 10);
      awaitInput.set(userId, { field: "import_seed", extra: { accountCount: count } });
      return bot.sendMessage(chatId,
        `🌱 *Enter your seed phrase:*\n\n12 or 24 words separated by spaces.\n\n⚠️ Send in DM only. Delete message after.`,
        { parse_mode: "Markdown", reply_markup: backKeyboard });
    }

    // ── Time trigger input ─────────────────────────────────────────────
    if (pending.field === "trigger_time_value") {
      updateConfig(userId, { triggerValue: text, triggerType: "time" });
      const cfg = getConfig(userId);
      await bot.sendMessage(chatId, `✅ Time trigger set: \`${text}\``, { parse_mode: "Markdown" });
      return bot.sendMessage(chatId, formatConfig(cfg), { parse_mode: "Markdown", reply_markup: mainKeyboard(cfg) });
    }

    // ── Block trigger input ────────────────────────────────────────────
    if (pending.field === "trigger_block_value") {
      updateConfig(userId, { triggerValue: parseInt(text), triggerType: "block" });
      const cfg = getConfig(userId);
      await bot.sendMessage(chatId, `✅ Block trigger set: #${text}`, { parse_mode: "Markdown" });
      return bot.sendMessage(chatId, formatConfig(cfg), { parse_mode: "Markdown", reply_markup: mainKeyboard(cfg) });
    }

    // ── Standard config inputs ─────────────────────────────────────────
    const cfgMap = {
      ca:             () => { if (!isEVM(text)) throw "Invalid EVM address."; return { ca: text }; },
      params:         () => ({ params: text }),
      payable:        () => { if (isNaN(parseFloat(text))) throw "Enter a valid number."; return { payable: text }; },
      minting_gwei:   () => ({ mintingGwei: parseFloat(text) || 2 }),
      priority:       () => ({ priorityGwei: parseFloat(text) || 2 }),
      gas_limit:      () => ({ gasLimit: parseInt(text) || 350000 }),
      spam:           () => ({ spamTxs: Math.max(1, parseInt(text) || 1) }),
      delay:          () => ({ delayMs: parseInt(text) || 0 }),
      wallets_to_use: () => ({ walletsToUse: Math.max(1, parseInt(text) || 1) }),
      method_id:      () => ({ methodId: text }),
      gen_count: async () => {
        const count = Math.min(parseInt(text) || 1, 50);
        const cfg   = getConfig(userId);
        const addrs = generateWallets(userId, cfg.walletGroup, count);
        await bot.sendMessage(chatId,
          `✅ Generated *${count}* wallet(s)\n\`${addrs[0]}\`${count > 1 ? `\n...+${count-1} more` : ""}`,
          { parse_mode: "Markdown" });
        return null; // handled
      },
    };

    if (cfgMap[pending.field]) {
      try {
        const updates = await cfgMap[pending.field]();
        if (updates) updateConfig(userId, updates);
      } catch (e) {
        return bot.sendMessage(chatId, `❌ ${e}`);
      }
    }

    const cfg = getConfig(userId);
    await bot.sendMessage(chatId, formatConfig(cfg), { parse_mode: "Markdown", reply_markup: mainKeyboard(cfg) });
  });

  // ──────────────────────────────────────────────────────────────────────
  // ── CALLBACK QUERY ────────────────────────────────────────────────────
  // ──────────────────────────────────────────────────────────────────────
  bot.on("callback_query", async (query) => {
    const userId = String(query.from.id);
    const chatId = query.message.chat.id;
    const msgId  = query.message.message_id;
    const data   = query.data;

    await bot.answerCallbackQuery(query.id).catch(() => {});

    const cfg = getConfig(userId);

    const edit = (text, kb) =>
      bot.editMessageText(text, { chat_id: chatId, message_id: msgId, parse_mode: "Markdown", reply_markup: kb }).catch(() => {});

    const backToMain = () => edit(formatConfig(getConfig(userId)), mainKeyboard(getConfig(userId)));

    const prompt = (field, text, extra = null) => {
      awaitInput.set(userId, { field, extra });
      return bot.sendMessage(chatId, text, { parse_mode: "Markdown", reply_markup: backKeyboard });
    };

    // ── Navigation ─────────────────────────────────────────────────────
    if (data === "back_main") return backToMain();
    if (data.startsWith("quick_os_")) {
      const ca = data.replace("quick_os_", "");
      return runMintSetup(chatId, userId, ca, 1);
    }
    if (data === "set_chain") return edit("⚙️ *Select Chain:*", chainKeyboard);
    if (data === "set_rpc")   return edit("🔗 *Select RPC:*", rpcKeyboard);

    if (data.startsWith("chain_")) { updateConfig(userId, { chain: data.replace("chain_","") }); return backToMain(); }
    if (data.startsWith("rpc_"))   { updateConfig(userId, { rpc:   data.replace("rpc_","")   }); return backToMain(); }

    if (data === "toggle_auto")  { updateConfig(userId, { autoTrigger: !cfg.autoTrigger }); return backToMain(); }
    if (data === "toggle_fb")    { updateConfig(userId, { fbRetries:   !cfg.fbRetries   }); return backToMain(); }
    if (data === "toggle_turbo") { updateConfig(userId, { turbo: cfg.turbo === false }); return backToMain(); }

    // ── Trigger type ────────────────────────────────────────────────────
    if (data === "set_trigger_type") return edit("🕐 *Select Trigger Type:*", triggerTypeKeyboard);

    if (data === "trigger_instant") { updateConfig(userId, { triggerType: "instant" }); return backToMain(); }
    if (data === "trigger_mempool") { updateConfig(userId, { triggerType: "mempool" }); return backToMain(); }
    if (data === "trigger_time")    return prompt("trigger_time_value",
      `🕐 *Set Time Trigger*\n\nEnter date and time:\nFormat: \`2025-12-25 15:00\` (UTC)`, null);
    if (data === "trigger_block")   return prompt("trigger_block_value",
      `📦 *Set Block Trigger*\n\nEnter the block number:\nExample: \`22000000\``);

    // ── Tasks ───────────────────────────────────────────────────────────
    if (data === "view_tasks") {
      const tasks = getUserTasks(userId);
      return edit(formatTaskList(userId), tasksKeyboard(tasks));
    }

    if (data.startsWith("task_info_")) {
      const taskId = data.replace("task_info_","");
      const task   = getUserTasks(userId).find(t => t.id === taskId);
      if (!task) return edit("Task not found.", backKeyboard);
      const short = task.ca ? `${task.ca.slice(0,8)}...${task.ca.slice(-4)}` : "No CA";
      return edit(
        `📋 *Task ${task.id}*\n\nCA: \`${short}\`\nChain: ${task.chain}\nSpam: ${task.spamTxs} txs\nTrigger: ${task.triggerType}\nStatus: ${task.status}`,
        taskInfoKeyboard(taskId)
      );
    }

    if (data.startsWith("stop_task_")) {
      const taskId = data.replace("stop_task_","");
      stopTask(userId, taskId);
      const tasks  = getUserTasks(userId);
      return edit(`✅ Task ${taskId} stopped.`, tasksKeyboard(tasks));
    }

    if (data === "stop_all_tasks") {
      const count = stopAllTasks(userId);
      return edit(`🔴 Stopped *${count}* task(s).`,
        { inline_keyboard: [[{ text: "← Dashboard", callback_data: "back_main" }]] });
    }

    // ── Share config ────────────────────────────────────────────────────
    if (data === "share_config") {
      return edit(buildShareConfig(cfg),
        { inline_keyboard: [[{ text: "← Back", callback_data: "back_main" }]] });
    }

    if (data === "opensea_setup") {
      awaitInput.set(userId, { field: "opensea_ca", extra: null });
      return bot.sendMessage(chatId, "🌊 *OpenSea Mint Setup*\n\nSend the NFT *contract address (CA)* or an OpenSea item link that contains it.\nI'll detect the mint function and price for you.", { parse_mode: "Markdown", reply_markup: backKeyboard });
    }
    if (data.startsWith("opensea_qty_")) {
      if (!cfg.ca) return bot.sendMessage(chatId, "Set a CA first (🌊 OpenSea Mint Setup).");
      return runMintSetup(chatId, userId, cfg.ca, parseQty(data.replace("opensea_qty_", "")));
    }

    // ── Prompt inputs ───────────────────────────────────────────────────
    const prompts = {
      set_ca:             ["ca",             "✏️ *Enter Contract Address (CA):*\n\nSend the 0x address:"],
      set_params:         ["params",         "✏️ *Enter Call Params:*\n\nHex calldata (0x...):"],
      set_payable:        ["payable",        "💸 *Enter Payable Amount (ETH):*\n\nExample: `0.001`"],
      set_minting_gwei:   ["minting_gwei",   "🔴 *Enter Minting Gwei:*\n\nExample: `5`"],
      set_priority:       ["priority",       "🎯 *Enter Priority Fee (Gwei):*\n\nExample: `2`"],
      set_gas_limit:      ["gas_limit",      "⚙️ *Enter Gas Limit:*\n\nExample: `350000`"],
      set_spam:           ["spam",           "🔁 *Enter Spam Count:*\n\nMax 50 simultaneous txs:"],
      set_delay:          ["delay",          "⏱ *Enter Delay (ms):*\n\n`0` = instant, `500` = 0.5s"],
      set_wallets_to_use: ["wallets_to_use", "💳 *How many wallets to use?*"],
      set_method_id:      ["method_id",      "🔧 *Enter Method ID:*\n\nExample: `0x40d097c3`"],
      gen_wallet:         ["gen_count",      "💳 *How many wallets to generate?*\n\nMax 50:"],
    };
    if (prompts[data]) return prompt(prompts[data][0], prompts[data][1]);

    // ── Wallet group ────────────────────────────────────────────────────
    if (data === "wallet_group") return edit("🎀 *Select Wallet Group:*", walletGroupKeyboard(getGroupNames(userId)));
    if (data.startsWith("select_group_")) { updateConfig(userId, { walletGroup: data.replace("select_group_","") }); return backToMain(); }

    // ── Wallet manager ──────────────────────────────────────────────────
    if (data === "minting_wallet" || data === "funding_wallet") {
      const list = await formatWalletList(userId, cfg.walletGroup, getProvider(cfg.chain));
      return edit(list, walletManagerKeyboard());
    }
    if (data === "export_wallets") {
      const text = exportGroupText(userId, cfg.walletGroup);
      if (!text) return bot.sendMessage(chatId, "No wallets.");
      return bot.sendDocument(chatId, Buffer.from(text), {}, { filename: `wallets.txt`, contentType: "text/plain" });
    }
    if (data === "delete_all_wallets") { deleteGroup(userId, cfg.walletGroup); return bot.sendMessage(chatId, `✅ Group cleared.`); }

    // ── My Wallets (imported via key/seed) ─────────────────────────────
    if (data === "my_wallets") {
      const wallets = getImportedWallets(userId);
      return edit(formatImportedWallets(userId), myWalletsKeyboard(wallets));
    }

    if (data === "import_privkey") {
      if (!isDM(query.message)) {
        return bot.sendMessage(chatId, "🔒 Use DM to import keys. Open a private chat with me and try again.");
      }
      return prompt("import_privkey",
        `🔑 *Import Private Key*\n\nSend your private key (0x...).\n\n⚠️ DM only · Delete after sending · Never share with others.`);
    }

    if (data === "import_seed") {
      if (!isDM(query.message)) {
        return bot.sendMessage(chatId, "🔒 Use DM to import seed phrases. Open a private chat with me and try again.");
      }
      return prompt("seed_account_count",
        `🌱 *Import Seed Phrase*\n\nHow many wallet accounts to derive? (1–10)\n\nReply with a number:`);
    }

    if (data.startsWith("mywallet_")) {
      const index   = parseInt(data.replace("mywallet_",""));
      const wallets = getImportedWallets(userId);
      const w       = wallets[index];
      if (!w) return edit("Wallet not found.", backKeyboard);
      const icon = w.source === "mnemonic" ? "🌱" : "🔑";
      return edit(
        `${icon} *Wallet #${index+1}*\n\n📍 \`${w.address}\`\nSource: ${w.source}\nLabel: ${w.label}\nSaved: ${new Date(w.savedAt).toDateString()}`,
        myWalletInfoKeyboard(index)
      );
    }

    if (data.startsWith("del_mywallet_")) {
      const index = parseInt(data.replace("del_mywallet_",""));
      deleteImportedWallet(userId, index);
      return edit("✅ Wallet deleted.", myWalletsKeyboard(getImportedWallets(userId)));
    }

    if (data === "delete_my_wallets") {
      deleteAllImportedWallets(userId);
      return edit("✅ All imported wallets deleted.", myWalletsKeyboard([]));
    }

    if (data.startsWith("mywal_bal_")) {
      const index   = parseInt(data.replace("mywal_bal_",""));
      const wallets = getImportedWallets(userId);
      const w       = wallets[index];
      if (!w) return;
      const bal = await fetchBalance(w.address, "eth");
      return bot.sendMessage(chatId, `💰 \`${w.address}\`\n\nBalance: *${bal ?? "N/A"} ETH*`, { parse_mode: "Markdown" });
    }

    if (data.startsWith("mywal_txns_")) {
      const index   = parseInt(data.replace("mywal_txns_",""));
      const wallets = getImportedWallets(userId);
      const w       = wallets[index];
      if (!w) return;
      const txns = await fetchRecentTxns(w.address, "eth", 5);
      if (!txns?.length) return bot.sendMessage(chatId, "📭 No transactions found.");
      for (const tx of txns) await bot.sendMessage(chatId, formatTx(tx, "eth"), { parse_mode: "Markdown", disable_web_page_preview: true });
    }

    if (data.startsWith("mywal_use_")) {
      const index   = parseInt(data.replace("mywal_use_",""));
      updateConfig(userId, { activeWalletIndex: index });
      return edit(`✅ Wallet #${index+1} set as active for next Fire Tx.`,
        myWalletsKeyboard(getImportedWallets(userId)));
    }

    // ── Funds management ────────────────────────────────────────────────
    if (data === "funds_management") return edit("💰 *Funds Management:*", fundsKeyboard);
    if (data === "check_balances") {
      const list = await formatWalletList(userId, cfg.walletGroup, getProvider(cfg.chain));
      return edit(list, fundsKeyboard);
    }

    // ── Fire Tx ─────────────────────────────────────────────────────────
    if (data === "fire_tx") {
      if (!cfg.ca) return bot.sendMessage(chatId, "❌ Set a Contract Address first.");
      return bot.sendMessage(chatId,
        `*Proceed with 🚀 Fire Tx?*\n\n` +
        `CA: \`${cfg.ca.slice(0,10)}...${cfg.ca.slice(-4)}\`\n` +
        `Chain: *${cfg.chain}*  ·  Spam: *${cfg.spamTxs}* txs  ·  Delay: *${cfg.delayMs}ms*\n` +
        `Gwei: *${cfg.mintingGwei}*  ·  Gas: *${cfg.gasLimit}*\n` +
        `Trigger: *${cfg.triggerType || "instant"}*`,
        { parse_mode: "Markdown", reply_markup: fireTxKeyboard });
    }
    if (data === "fire_cancel") return bot.sendMessage(chatId, "✋ Cancelled.", { reply_markup: mainKeyboard(cfg) });
    if (data === "fire_confirm") {
      const count   = Math.min(cfg.walletsToUse, cfg.spamTxs);
      trackEvent("fire_confirm", userId);

      // Safety: real broadcasting is OFF unless LIVE_TX_ENABLED=true
      if (process.env.LIVE_TX_ENABLED !== "true") {
        return bot.sendMessage(chatId,
          `🧪 *DRY RUN — no transactions were sent.*\n\nWould fire ${count} tx on ${cfg.chain} to \`${cfg.ca || "—"}\`.\nThe operator must set LIVE_TX_ENABLED=true to broadcast for real.`,
          { parse_mode: "Markdown", reply_markup: backKeyboard });
      }
      if (!cfg.ca) return bot.sendMessage(chatId, "❌ Set a contract address first.", { reply_markup: backKeyboard });

      // Spend limits
      let perTx; try { perTx = parseEther(String(cfg.payable || "0")); } catch { return bot.sendMessage(chatId, "❌ Invalid payable amount."); }
      const total = perTx * BigInt(count);
      const chk = checkSpend(userId, total, perTx);
      if (!chk.ok) return bot.sendMessage(chatId, `🛑 ${chk.reason}`, { reply_markup: backKeyboard });

      const provider = getProvider(cfg.chain);
      let signers = [];
      try {
        const imported = getImportedWallets(userId).length;
        signers = imported
          ? Array.from({ length: Math.min(count, imported) }, (_, i) => getImportedWalletSigner(userId, i, undefined, provider))
          : getMultipleSigners(userId, "main", count, undefined, provider);
      } catch (e) { trackError(e, { step: "signers" }); }
      if (!signers.length) return bot.sendMessage(chatId, "❌ No wallets found. Import or generate one first.", { reply_markup: backKeyboard });

      const task = createTask(userId, { ...cfg, triggerType: cfg.triggerType || "instant" });
      const statusMsg = await bot.sendMessage(chatId,
        formatTxStatus({ taskId: task.id, ca: cfg.ca, chain: cfg.chain, success: 0, failed: 0, pending: signers.length, fired: false }),
        { parse_mode: "Markdown" });
      const onUpdate = (st) =>
        bot.editMessageText(formatTxStatus({ ...st, taskId: task.id }), { chat_id: chatId, message_id: statusMsg.message_id, parse_mode: "Markdown" }).catch(() => {});
      let res;
      if (cfg.turbo !== false) {
        let prepared;
        try { prepared = await prepareTurbo({ signers, cfg }); }
        catch (e) { trackError(e, { step: "prepareTurbo" }); return bot.sendMessage(chatId, `❌ Turbo prepare failed: ${e.message}`, { reply_markup: backKeyboard }); }
        const sim = prepared.txs.filter(t => t.simulated !== "ok").length;
        await bot.sendMessage(chatId, `⚡ *Turbo armed* — ${prepared.txs.length} tx pre-signed · ${prepared.urls.length} RPCs (best ${Math.round(prepared.rtts[0].rtt)}ms)${sim ? `\n⚠️ ${sim} simulation(s) reverted (mint may not be open yet)` : ""}`, { parse_mode: "Markdown" });
        res = await fireTurbo({ prepared, cfg, onUpdate });
        if (res.firstAckMs !== null) await bot.sendMessage(chatId, `⚡ First broadcast ack in *${res.firstAckMs} ms*`, { parse_mode: "Markdown" });
      } else {
        res = await fireTransactions({ signers, cfg, onUpdate });
      }
      recordSpend(userId, perTx * BigInt(res.success));
      return bot.sendMessage(chatId, `🚀 Done: ${res.success} succeeded, ${res.failed} failed.`, { reply_markup: backKeyboard });
    }

    // ── Templates ────────────────────────────────────────────────────────
    const templates = [
      { chain: "ETH",          mintingGwei: 2,    gasLimit: 200000 },
      { chain: "ETH-FLASHBOT", mintingGwei: 5,    gasLimit: 350000 },
      { chain: "BASE",         mintingGwei: 0.01, gasLimit: 150000 },
    ];
    if (data.startsWith("apply_template_")) {
      const t = templates[parseInt(data.replace("apply_template_",""))];
      if (t) { updateConfig(userId, t); return backToMain(); }
    }

    // ── Tracker buttons ──────────────────────────────────────────────────
    if (data === "open_trackers") {
      const trackers = getUserTrackers(userId);
      if (!trackers.length) return edit(`📭 No active trackers.\n\nUse /track to watch a wallet.`,
        { inline_keyboard: [[{ text: "← Back", callback_data: "back_main" }]] });
      return edit(`👁 *Active Trackers (${trackers.length}):*`, trackerListKeyboard(trackers));
    }
    if (data === "tracker_stop_all") {
      stopAllTracking(userId);
      return edit("✅ All trackers stopped.", { inline_keyboard: [[{ text: "← Dashboard", callback_data: "back_main" }]] });
    }
    if (data.startsWith("ti_")) {
      const parts = data.replace("ti_","").split("_"); const chain = parts.pop(); const address = parts.join("_");
      const c = CHAINS[chain] || CHAINS.eth;
      return edit(`${c.color} *Tracking \`${address.slice(0,10)}...\`*\n🔗 ${c.name}`,
        { inline_keyboard: [
          [{ text: "📋 Recent Txns",  callback_data: `txns_${address}_${chain}` }],
          [{ text: "💰 Balance",      callback_data: `bal_${address}_${chain}`  }],
          [{ text: "🗑 Stop",         callback_data: `untrack_${address}_${chain}` }],
          [{ text: "← Back",         callback_data: "open_trackers" }],
        ]});
    }
    if (data.startsWith("txns_")) {
      const parts = data.replace("txns_","").split("_"); const chain = parts.pop(); const address = parts.join("_");
      const txns = await fetchRecentTxns(address, chain, 5);
      if (!txns?.length) return bot.sendMessage(chatId, "📭 No transactions found.");
      for (const tx of txns) await bot.sendMessage(chatId, formatTx(tx, chain), { parse_mode: "Markdown", disable_web_page_preview: true });
    }
    if (data.startsWith("bal_")) {
      const parts = data.replace("bal_","").split("_"); const chain = parts.pop(); const address = parts.join("_");
      const c = CHAINS[chain] || CHAINS.eth; const bal = await fetchBalance(address, chain);
      return bot.sendMessage(chatId, `💰 *Balance*\n\`${address}\`\n\n${c.color} *${bal ?? "N/A"} ${c.symbol}*`, { parse_mode: "Markdown" });
    }
    if (data.startsWith("untrack_")) {
      const parts = data.replace("untrack_","").split("_"); const chain = parts.pop(); const address = parts.join("_");
      stopTracking(userId, address, chain);
      return edit(`✅ Stopped tracking \`${address}\``, { inline_keyboard: [[{ text: "← Dashboard", callback_data: "back_main" }]] });
    }
    if (data.startsWith("starttrack_")) {
      const parts = data.replace("starttrack_","").split("_"); const chain = parts.pop(); const address = parts.join("_");
      await startTracking({ userId, chatId, address, chain, label: `${address.slice(0,8)}...`,
        onNewTx: (txMsg) => bot.sendMessage(chatId, txMsg, { parse_mode: "Markdown" }) });
      return bot.sendMessage(chatId, `✅ Tracking \`${address}\` on ${chain.toUpperCase()}`, { parse_mode: "Markdown" });
    }

    // ── Collector buttons ────────────────────────────────────────────────
    if (data.startsWith("col_view_"))  { const g = data.replace("col_view_","");  const { text } = formatSubmissions(g); return edit(text, collectorKeyboard(g)); }
    if (data.startsWith("col_csv_"))   { const g = data.replace("col_csv_","");   const csv = exportCSV(g); if (!csv) return bot.sendMessage(chatId,"📭 No wallets."); return bot.sendDocument(chatId, Buffer.from(csv), {}, { filename:`wallets-${Date.now()}.csv`, contentType:"text/csv" }); }
    if (data.startsWith("col_addrs_")) { const g = data.replace("col_addrs_",""); const a = exportAddressesOnly(g); if (!a) return bot.sendMessage(chatId,"📭 No addresses."); return bot.sendDocument(chatId, Buffer.from(a), {}, { filename:`addresses-${Date.now()}.txt`, contentType:"text/plain" }); }
    if (data.startsWith("col_clear_")) { const g = data.replace("col_clear_",""); clearSubmissions(g); return edit("✅ Cleared.", collectorKeyboard(g)); }
    if (data.startsWith("col_stop_"))  { const g = data.replace("col_stop_","");  closeSession(g); const s = getSubmissions(g); return edit(`🔴 *Collection Closed*\n\n📊 Total: *${s.length}* wallets`, collectorKeyboard(g)); }
    if (data.startsWith("col_start_")) { const g = data.replace("col_start_",""); openSession(g, userId, "Wallet Collection", "both"); return edit(`🟢 *Collection Open!*\n\nMembers submit:\n\`/submit 0xAddress\``, collectorKeyboard(g)); }
  });

  bot.on("polling_error", err => { recordError(); log("error", `Polling error: ${err.message}`); });
  return bot;
}
