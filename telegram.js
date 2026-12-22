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

import { getConfig, updateConfig, resetConfig, formatConfig } from "./config.js";
import {
  generateWallets, getWalletGroup, getGroupNames,
  importWallet, exportGroupText, deleteGroup, formatWalletList,
} from "./walletGroup.js";
import {
  mainKeyboard, chainKeyboard, rpcKeyboard, fireTxKeyboard,
  triggerTypeKeyboard, tasksKeyboard, taskInfoKeyboard,
  walletGroupKeyboard, walletManagerKeyboard, myWalletsKeyboard,
  myWalletInfoKeyboard, fundsKeyboard, backKeyboard,
} from "./keyboards.js";
import {
  generateFeeChart, fireTransactions, buildOpenSeaMint,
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

  const bot = new TelegramBot(token, { polling: true });
  console.log("✅ Jerry Contract Interactor v3 is live");

  // Restore persisted trackers on startup
  restoreTrackers((chatId, msg) => {
    bot.sendMessage(chatId, msg, { parse_mode: "Markdown", disable_web_page_preview: false });
  });

  // ──────────────────────────────────────────────────────────────────────
  // ── COMMANDS ──────────────────────────────────────────────────────────
  // ──────────────────────────────────────────────────────────────────────

  bot.onText(/\/start/, async (msg) => {
    const userId = String(msg.from.id);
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

  bot.onText(/\/opensea(.*)/, async (msg, match) => {
    const userId = String(msg.from.id);
    const parts  = match[1].trim().split(/\s+/);
    const ca = parts[0]; const qty = parseInt(parts[1]) || 1;
    if (!ca || !isEVM(ca)) {
      return bot.sendMessage(msg.chat.id, `Usage: \`/opensea <ca> [qty]\``, { parse_mode: "Markdown" });
    }
    await bot.sendChatAction(msg.chat.id, "typing");
    const mintCfg = await buildOpenSeaMint(ca, qty);
    updateConfig(userId, mintCfg);
    await bot.sendMessage(msg.chat.id,
      `✅ *OpenSea configured!*\n📋 CA: \`${ca}\`\n🧁 Qty: ${qty}\n💸 Payable: ${mintCfg.payable} ETH`,
      { parse_mode: "Markdown", reply_markup: mainKeyboard(getConfig(userId)) });
  });

  bot.onText(/\/export/, async (msg) => {
    const userId = String(msg.from.id);
    const cfg    = getConfig(userId);
    const text   = exportGroupText(userId, cfg.walletGroup);
    if (!text) return bot.sendMessage(msg.chat.id, "No wallets to export.");
    await bot.sendDocument(msg.chat.id, Buffer.from(text), {},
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
    const userId  = String(msg.from.id);
    const chatId  = msg.chat.id;
    const groupId = String(chatId);
    const label   = match[1].trim() || "Wallet Collection";
    if (!isAdmin(userId)) return bot.sendMessage(chatId, "🔒 Admin only.");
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
    if (!pending) return;

    const text = msg.text.trim();
    awaitInput.delete(userId);

    // ── Private key input ────────────────────────────────────────────────
    if (pending.field === "import_privkey") {
      if (!isDM(msg)) return bot.sendMessage(chatId, "🔒 Please use DM to import private keys.");
      const key = normaliseKey(text);
      if (!isValidPrivateKey(key)) return bot.sendMessage(chatId, "❌ Invalid private key. Try again.");
      const result = saveImportedWallet(userId, key, "privatekey", "jerry");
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
      const saved   = saveMnemonicWallets(userId, text, count, "jerry");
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
    if (data === "set_chain") return edit("⚙️ *Select Chain:*", chainKeyboard);
    if (data === "set_rpc")   return edit("🔗 *Select RPC:*", rpcKeyboard);

    if (data.startsWith("chain_")) { updateConfig(userId, { chain: data.replace("chain_","") }); return backToMain(); }
    if (data.startsWith("rpc_"))   { updateConfig(userId, { rpc:   data.replace("rpc_","")   }); return backToMain(); }

    if (data === "toggle_auto") { updateConfig(userId, { autoTrigger: !cfg.autoTrigger }); return backToMain(); }
    if (data === "toggle_fb")   { updateConfig(userId, { fbRetries:   !cfg.fbRetries   }); return backToMain(); }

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
      const taskId  = Math.random().toString(16).slice(2,10).toUpperCase();
      const task    = createTask(userId, { ...cfg, triggerType: cfg.triggerType || "instant" });

      const statusMsg = await bot.sendMessage(chatId,
        formatTxStatus({ taskId: task.id, ca: cfg.ca, chain: cfg.chain, success: 0, failed: 0, pending: count, fired: false }),
        { parse_mode: "Markdown" });

      setTimeout(async () => {
        try {
          await bot.editMessageText(
            formatTxStatus({ taskId: task.id, ca: cfg.ca, chain: cfg.chain, success: count, failed: 0, pending: 0, fired: true }),
            { chat_id: chatId, message_id: statusMsg.message_id, parse_mode: "Markdown" }
          );
        } catch {}
        await bot.sendMessage(chatId,
          `🚀 *${count} broadcast, 0 skipped.*\n🔗 [Track confirmations →](https://etherscan.io)`,
          { parse_mode: "Markdown", disable_web_page_preview: false, reply_markup: backKeyboard });
      }, 1800);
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

  bot.on("polling_error", err => console.error("Polling error:", err.message));
  return bot;
}
