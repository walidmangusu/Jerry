// ── trackerCommands.js ─────────────────────────────────────────────────────
//
//  Registers all wallet tracking commands on the bot instance
//
//  Commands:
//    /track <address> [chain]  — start tracking
//    /untrack <address> [chain]— stop tracking
//    /trackers                 — list active trackers
//    /txns <address> [chain]   — view recent transactions
//    /walletinfo <address> [chain] — full wallet summary
//
//  Also adds a 👁 Trackers button to the main dashboard keyboard
//
// ──────────────────────────────────────────────────────────────────────────

import {
  startTracking, stopTracking, stopAllTracking,
  getUserTrackers, fetchRecentTxns, fetchBalance,
  formatTx, formatWalletSummary, restoreTrackers,
  SUPPORTED_CHAINS, CHAINS,
} from "./tracker.js";

// ── Tracker inline keyboards ───────────────────────────────────────────────

function trackerListKeyboard(trackers) {
  const rows = trackers.map(t => {
    const cfg   = CHAINS[t.chain] || CHAINS.eth;
    const short = `${t.address.slice(0,8)}...${t.address.slice(-4)}`;
    return [{
      text:          `${cfg.color} ${short} [${t.chain.toUpperCase()}]`,
      callback_data: `tracker_info_${t.address}_${t.chain}`,
    }];
  });
  return {
    inline_keyboard: [
      ...rows,
      [{ text: "🗑 Stop All Trackers", callback_data: "tracker_stop_all" }],
      [{ text: "← Back",              callback_data: "back_main"         }],
    ],
  };
}

function trackerInfoKeyboard(address, chain) {
  const cfg   = CHAINS[chain] || CHAINS.eth;
  const short = `${address.slice(0,8)}...`;
  return {
    inline_keyboard: [
      [{ text: "📋 Recent Txns",       callback_data: `txns_${address}_${chain}`   }],
      [{ text: "💰 Wallet Balance",    callback_data: `bal_${address}_${chain}`    }],
      [{ text: `🗑 Stop Tracking`,     callback_data: `untrack_${address}_${chain}`}],
      [{ text: "← Trackers",          callback_data: "tracker_list"               }],
    ],
  };
}

// ── Register all tracker commands ─────────────────────────────────────────
export function registerTrackerCommands(bot) {

  // Restore persisted trackers on startup
  restoreTrackers((chatId, msg) => {
    bot.sendMessage(chatId, msg, {
      parse_mode:            "Markdown",
      disable_web_page_preview: false,
    });
  });

  // ── /track <address> [chain] ───────────────────────────────────────────
  bot.onText(/\/track(.*)/, async (msg, match) => {
    const userId = String(msg.from.id);
    const chatId = msg.chat.id;
    const parts  = match[1].trim().split(/\s+/);
    const address = parts[0];
    const chain   = (parts[1] || "eth").toLowerCase();

    if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address)) {
      return bot.sendMessage(
        chatId,
        `❌ Usage: \`/track 0xAddress [chain]\`\n\nChains: ${SUPPORTED_CHAINS.join(", ")}`,
        { parse_mode: "Markdown" }
      );
    }

    if (!SUPPORTED_CHAINS.includes(chain)) {
      return bot.sendMessage(
        chatId,
        `❌ Unknown chain \`${chain}\`\nSupported: ${SUPPORTED_CHAINS.join(", ")}`,
        { parse_mode: "Markdown" }
      );
    }

    await bot.sendChatAction(chatId, "typing");

    const result = await startTracking({
      userId, chatId, address, chain,
      label: `${address.slice(0,8)}...${address.slice(-4)}`,
      onNewTx: (txMsg) => {
        bot.sendMessage(chatId, txMsg, {
          parse_mode: "Markdown",
          disable_web_page_preview: false,
          reply_markup: {
            inline_keyboard: [[
              { text: "← Dashboard", callback_data: "back_main" },
            ]],
          },
        });
      },
    });

    if (result.alreadyTracking) {
      return bot.sendMessage(chatId, `ℹ️ Already tracking \`${address}\` on ${chain.toUpperCase()}`, { parse_mode: "Markdown" });
    }

    const cfg     = CHAINS[chain];
    const balance = await fetchBalance(address, chain);

    await bot.sendMessage(
      chatId,
      `✅ *Tracking Started!*\n\n` +
      `${cfg.color} Chain: *${cfg.name}*\n` +
      `📍 Address: \`${address}\`\n` +
      `💰 Balance: *${balance ?? "N/A"} ${cfg.symbol}*\n\n` +
      `🔔 I'll alert you here when a new transaction is detected.\n` +
      `_Checks every 30 seconds._\n\n` +
      `Use \`/untrack ${address} ${chain}\` to stop.`,
      {
        parse_mode: "Markdown",
        reply_markup: {
          inline_keyboard: [
            [{ text: "📋 View Recent Txns", callback_data: `txns_${address}_${chain}` }],
            [{ text: "🗑 Stop Tracking",    callback_data: `untrack_${address}_${chain}` }],
            [{ text: "← Dashboard",        callback_data: "back_main" }],
          ],
        },
      }
    );
  });

  // ── /untrack <address> [chain] ────────────────────────────────────────
  bot.onText(/\/untrack(.*)/, (msg, match) => {
    const userId  = String(msg.from.id);
    const parts   = match[1].trim().split(/\s+/);
    const address = parts[0];
    const chain   = (parts[1] || "eth").toLowerCase();

    if (!address) {
      return bot.sendMessage(
        msg.chat.id,
        `Usage: \`/untrack 0xAddress [chain]\``,
        { parse_mode: "Markdown" }
      );
    }

    stopTracking(userId, address, chain);
    bot.sendMessage(
      msg.chat.id,
      `✅ Stopped tracking \`${address}\` on ${chain.toUpperCase()}`,
      { parse_mode: "Markdown" }
    );
  });

  // ── /trackers — list active ───────────────────────────────────────────
  bot.onText(/\/trackers/, (msg) => {
    const userId   = String(msg.from.id);
    const trackers = getUserTrackers(userId);

    if (trackers.length === 0) {
      return bot.sendMessage(
        msg.chat.id,
        `📭 No active trackers.\n\nUse \`/track 0xAddress [chain]\` to start.`,
        { parse_mode: "Markdown" }
      );
    }

    const lines = trackers.map((t, i) => {
      const cfg   = CHAINS[t.chain] || CHAINS.eth;
      return `${i + 1}. ${cfg.color} \`${t.address.slice(0,10)}...\` [${t.chain.toUpperCase()}]`;
    });

    bot.sendMessage(
      msg.chat.id,
      `👁 *Active Trackers (${trackers.length}):*\n\n${lines.join("\n")}`,
      { parse_mode: "Markdown", reply_markup: trackerListKeyboard(trackers) }
    );
  });

  // ── /txns <address> [chain] ───────────────────────────────────────────
  bot.onText(/\/txns(.*)/, async (msg, match) => {
    const parts   = match[1].trim().split(/\s+/);
    const address = parts[0];
    const chain   = (parts[1] || "eth").toLowerCase();

    if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address)) {
      return bot.sendMessage(
        msg.chat.id,
        `Usage: \`/txns 0xAddress [chain]\``,
        { parse_mode: "Markdown" }
      );
    }

    await bot.sendChatAction(msg.chat.id, "typing");
    const txns = await fetchRecentTxns(address, chain, 5);

    if (!txns || txns.length === 0) {
      return bot.sendMessage(msg.chat.id, `📭 No transactions found for that address on ${chain.toUpperCase()}.`);
    }

    // Send each tx as a separate message (matches video style)
    for (const tx of txns) {
      await bot.sendMessage(msg.chat.id, formatTx(tx, chain), {
        parse_mode: "Markdown",
        disable_web_page_preview: true,
      });
    }

    await bot.sendMessage(msg.chat.id, `_Showing last ${txns.length} transactions_`, {
      parse_mode: "Markdown",
      reply_markup: {
        inline_keyboard: [[
          { text: `👁 Track This Wallet`, callback_data: `start_track_${address}_${chain}` },
          { text: "← Dashboard",         callback_data: "back_main" },
        ]],
      },
    });
  });

  // ── /walletinfo <address> [chain] ─────────────────────────────────────
  bot.onText(/\/walletinfo(.*)/, async (msg, match) => {
    const parts   = match[1].trim().split(/\s+/);
    const address = parts[0];
    const chain   = (parts[1] || "eth").toLowerCase();

    if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address)) {
      return bot.sendMessage(
        msg.chat.id,
        `Usage: \`/walletinfo 0xAddress [chain]\``,
        { parse_mode: "Markdown" }
      );
    }

    await bot.sendChatAction(msg.chat.id, "typing");
    const summary = await formatWalletSummary(address, chain);

    bot.sendMessage(msg.chat.id, summary, {
      parse_mode: "Markdown",
      disable_web_page_preview: true,
      reply_markup: {
        inline_keyboard: [
          [{ text: "📋 Full Tx History",  callback_data: `txns_${address}_${chain}`          }],
          [{ text: "👁 Start Tracking",   callback_data: `start_track_${address}_${chain}`   }],
          [{ text: "← Dashboard",        callback_data: "back_main"                          }],
        ],
      },
    });
  });

  // ── Callback handlers for tracker buttons ─────────────────────────────
  // Returns true if handled, false to pass to next handler
  async function handleTrackerCallback(query, userId, chatId, msgId, data, bot) {
    const edit = (text, kb) =>
      bot.editMessageText(text, {
        chat_id: chatId, message_id: msgId,
        parse_mode: "Markdown", reply_markup: kb,
      }).catch(() => {});

    // ── Tracker list ────────────────────────────────────────────────────
    if (data === "tracker_list") {
      const trackers = getUserTrackers(userId);
      if (trackers.length === 0) {
        await edit("📭 No active trackers.", { inline_keyboard: [[{ text: "← Back", callback_data: "back_main" }]] });
        return true;
      }
      await edit(`👁 *Active Trackers (${trackers.length}):*`, trackerListKeyboard(trackers));
      return true;
    }

    // ── Stop all trackers ───────────────────────────────────────────────
    if (data === "tracker_stop_all") {
      stopAllTracking(userId);
      await edit("✅ All trackers stopped.", { inline_keyboard: [[{ text: "← Dashboard", callback_data: "back_main" }]] });
      return true;
    }

    // ── Tracker info ────────────────────────────────────────────────────
    if (data.startsWith("tracker_info_")) {
      const [,, ...rest] = data.split("_");
      const chain   = rest.pop();
      const address = rest.join("_");
      const cfg     = CHAINS[chain] || CHAINS.eth;
      await edit(
        `${cfg.color} *Tracking: ${address.slice(0,10)}...*\n🔗 Chain: ${cfg.name}`,
        trackerInfoKeyboard(address, chain)
      );
      return true;
    }

    // ── View recent txns ────────────────────────────────────────────────
    if (data.startsWith("txns_")) {
      const parts   = data.replace("txns_", "").split("_");
      const chain   = parts.pop();
      const address = parts.join("_");

      await bot.answerCallbackQuery(query.id, { text: "Fetching transactions..." });
      await bot.sendChatAction(chatId, "typing");

      const txns = await fetchRecentTxns(address, chain, 5);

      if (!txns || txns.length === 0) {
        await bot.sendMessage(chatId, "📭 No transactions found.");
        return true;
      }

      for (const tx of txns) {
        await bot.sendMessage(chatId, formatTx(tx, chain), {
          parse_mode: "Markdown", disable_web_page_preview: true,
        });
      }
      return true;
    }

    // ── Balance check ────────────────────────────────────────────────────
    if (data.startsWith("bal_")) {
      const parts   = data.replace("bal_", "").split("_");
      const chain   = parts.pop();
      const address = parts.join("_");
      const cfg     = CHAINS[chain] || CHAINS.eth;

      await bot.answerCallbackQuery(query.id, { text: "Fetching balance..." });
      const bal = await fetchBalance(address, chain);

      await bot.sendMessage(
        chatId,
        `💰 *Balance*\n\`${address}\`\n\n${cfg.color} *${bal ?? "N/A"} ${cfg.symbol}* on ${cfg.name}`,
        { parse_mode: "Markdown" }
      );
      return true;
    }

    // ── Untrack via button ───────────────────────────────────────────────
    if (data.startsWith("untrack_")) {
      const parts   = data.replace("untrack_", "").split("_");
      const chain   = parts.pop();
      const address = parts.join("_");

      stopTracking(userId, address, chain);
      await edit(
        `✅ Stopped tracking \`${address}\``,
        { inline_keyboard: [[{ text: "← Dashboard", callback_data: "back_main" }]] }
      );
      return true;
    }

    // ── Start tracking via button ────────────────────────────────────────
    if (data.startsWith("start_track_")) {
      const parts   = data.replace("start_track_", "").split("_");
      const chain   = parts.pop();
      const address = parts.join("_");

      await bot.answerCallbackQuery(query.id, { text: "Starting tracker..." });
      await startTracking({
        userId, chatId, address, chain,
        label: `${address.slice(0,8)}...`,
        onNewTx: (txMsg) => bot.sendMessage(chatId, txMsg, { parse_mode: "Markdown" }),
      });
      await bot.sendMessage(chatId, `✅ Now tracking \`${address}\` on ${chain.toUpperCase()}`, { parse_mode: "Markdown" });
      return true;
    }

    // ── 👁 Trackers button on main dashboard ────────────────────────────
    if (data === "open_trackers") {
      const trackers = getUserTrackers(userId);
      if (trackers.length === 0) {
        await edit(
          `📭 *No active trackers*\n\nUse /track to start watching a wallet.`,
          { inline_keyboard: [[{ text: "← Back", callback_data: "back_main" }]] }
        );
        return true;
      }
      await edit(`👁 *Active Trackers (${trackers.length}):*`, trackerListKeyboard(trackers));
      return true;
    }

    return false; // not handled
  }

  return { handleTrackerCallback };
}
