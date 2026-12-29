// ── commands.js ── single source of truth for the command list ─────────────
//  Used for: Telegram's "/" menu (setMyCommands), Menu button (Free Mints
//  Mini App via setChatMenuButton), /help, and the welcome message on /start.
import fs from "fs";

export const COMMANDS = [
  // Core & Image 3 commands
  { cmd: "start",       desc: "Start / resume Jerry dashboard",        help: "Start / resume Jerry" },
  { cmd: "stop",        desc: "Pause Jerry alerts & activity",         help: "Pause Jerry" },
  { cmd: "help",        desc: "Show all commands",                     help: "Show this command list" },
  { cmd: "collect",     desc: "Submit wallet or open collection",      help: "Submit your wallet (or open group collection as admin)", ex: "/collect 0xYourWalletHere" },
  { cmd: "mint",        desc: "Analyze a mint link",                   help: "Analyze mint link", ex: "/mint https://mint.fun/drop 0xABC..." },
  { cmd: "track",       desc: "Track a wallet's transactions",         help: "Track a wallet. Chains: eth, bsc, polygon, base, arbitrum", ex: "/track 0xABC... eth" },
  { cmd: "untrack",     desc: "Stop tracking a wallet",                help: "Stop tracking a wallet", ex: "/untrack 0xABC..." },
  { cmd: "txns",        desc: "View recent transactions",              help: "View recent transactions", ex: "/txns 0xABC... eth" },
  { cmd: "mywallet",    desc: "See your submitted wallet",             help: "See your submitted wallet" },
  { cmd: "clear",       desc: "Reset conversation state",              help: "Reset conversation" },

  // Image 1 marketplace & explorer commands + OpenSea free mints
  { cmd: "freemints",   desc: "Live & upcoming OpenSea free mints",    help: "List live & upcoming free mints on OpenSea" },
  { cmd: "opensea",     desc: "Open OpenSea or load a mint",           help: "Open OpenSea marketplace or load a mint CA/URL", ex: "/opensea https://opensea.io/..." },
  { cmd: "magiceden",   desc: "Open Magic Eden marketplace",           help: "Open https://magiceden.io/" },
  { cmd: "etherscan",   desc: "Open Etherscan explorer",               help: "Open Etherscan (optional address or tx hash)", ex: "/etherscan 0xABC..." },

  // Existing Jerry v4 commands
  { cmd: "trackers",    desc: "List wallets you track",                help: "List your active trackers" },
  { cmd: "walletinfo",  desc: "Wallet balance & summary",              help: "Balance and summary of a wallet", ex: "/walletinfo 0xABC... eth" },
  { cmd: "submit",      desc: "Submit wallet to group collection",     help: "Members submit a wallet", ex: "/submit 0xYourWallet" },
  { cmd: "submissions", desc: "View collected wallets (admin)",        help: "View collected wallets (admin)" },
  { cmd: "stopcollect", desc: "Close wallet collection (admin)",       help: "Close the collection (admin)" },
  { cmd: "feechart",    desc: "Gas / fee chart",                       help: "Live gas & fee table for your chain" },
  { cmd: "template",    desc: "Apply a config template",               help: "Quick presets (ETH, Flashbots, Base)" },
  { cmd: "export",      desc: "Export wallets CSV / config",           help: "Export wallets as CSV (admin) or config/wallets" },
  { cmd: "reset",       desc: "Reset your config",                     help: "Reset settings to defaults" },
  { cmd: "trial",       desc: "Start free 3-day trial",                help: "Activate the free trial (once per user)" },
  { cmd: "redeem",      desc: "Redeem an access code",                 help: "Redeem an access code", ex: "/redeem A1B2C3D4" },
  { cmd: "pay",         desc: "Pay with ETH for access",               help: "Show payment address and plans" },
  { cmd: "verify",      desc: "Verify your payment tx hash",           help: "Confirm your ETH payment", ex: "/verify 0xTxHash" },
  { cmd: "plans",       desc: "View access plans & prices",            help: "View plans and prices" },
  { cmd: "ask",         desc: "Ask Jerry a Web3 question (AI)",        help: "AI answer about Web3/NFTs", ex: "/ask what is gas?" },
  { cmd: "mydata",      desc: "See what data we hold",                 help: "Show data stored about you" },
  { cmd: "deletedata",  desc: "Delete all your data",                  help: "Permanently erase your data", ex: "/deletedata CONFIRM" },
  { cmd: "privacy",     desc: "Privacy policy",                        help: "Privacy policy" },
  { cmd: "terms",       desc: "Terms of use",                          help: "Terms of use" },
];

export const ADMIN_COMMANDS = [
  { cmd: "wallets", desc: "List all collected wallets (admin)", help: "List all collected wallets" },
  { cmd: "gencode", desc: "Generate access code (admin)",       help: "Create an access code", ex: "/gencode pro" },
  { cmd: "stats",   desc: "Usage stats (admin)",                help: "Anonymous usage stats" },
];

export function helpText(isAdmin = false) {
  const line = (c) => `/${c.cmd} — ${c.help}${c.ex ? `\n   Example: ${c.ex}` : ""}`;
  return [
    "Jerry — Command List 🤖", "",
    ...COMMANDS.map(line),
    ...(isAdmin ? ["", "Admin only:", ...ADMIN_COMMANDS.map(line)] : []),
    "",
    "🧁 Drop any mint link and Jerry auto-detects it!",
    "🔥 Tap the Menu button for live & upcoming OpenSea free mints.",
  ].join("\n");
}

/** Registers the "/" menu for everyone + admin extras, and points the Menu button at the Free Mints Mini App when configured. */
export async function registerCommandMenu(bot, adminIds = []) {
  const toMenu = (list) => list.map(c => ({ command: c.cmd, description: c.desc.slice(0, 256) }));
  try {
    await bot.setMyCommands(toMenu(COMMANDS));
    for (const id of adminIds) {
      await bot.setMyCommands(toMenu([...COMMANDS, ...ADMIN_COMMANDS]), {
        scope: { type: "chat", chat_id: Number(id) },
      }).catch(() => {});
    }
    const miniAppUrl = (process.env.MINI_APP_URL || "").trim();
    if (miniAppUrl) {
      await bot.setChatMenuButton({
        menu_button: {
          type: "web_app",
          text: "Free Mints",
          web_app: { url: miniAppUrl },
        },
      }).catch((e) => console.error("setChatMenuButton web_app failed:", e.message));
    } else {
      await bot.setChatMenuButton({ menu_button: { type: "commands" } }).catch(() => {});
    }
  } catch (e) { console.error("setMyCommands failed:", e.message); }
}

// ── first-time visitor tracking ────────────────────────────────────────────
const SEEN = "./data/seen.json";
export function isFirstVisit(userId) {
  let d = {}; try { d = JSON.parse(fs.readFileSync(SEEN, "utf-8")); } catch {}
  if (d[userId]) return false;
  d[userId] = 1; fs.mkdirSync("./data", { recursive: true }); fs.writeFileSync(SEEN, JSON.stringify(d));
  return true;
}
