// ── ops/legal.js ───────────────────────────────────────────────────────────
//  Privacy policy / Terms text for the bot and full user-data erasure.
import fs from "fs";
import path from "path";

export const PRIVACY_TEXT = `🔒 *Jerry Privacy Policy*

*What we store:* your Telegram user ID, bot settings, wallet addresses you track/submit, tasks, and — only if you import them — your wallet keys, encrypted (AES-256-GCM) with a server-side secret.
*What we don't store:* message text beyond what's needed to run a command, or your IP.
*Analytics:* anonymous daily counts only (hashed, no wallet or chat content).
*Sharing:* no sale or sharing with third parties. Block explorers/RPC providers receive addresses you ask us to track. AI questions (/ask) are sent to Anthropic's API.
*Retention:* until you delete it. Backups rotate out within ~14 days.
*Your rights:* /deletedata erases all your data from Jerry (and queues removal from backups). /mydata shows what we hold.
*Security tip:* importing keys into any bot is risky. Prefer a fresh wallet with limited funds.`;

export const TERMS_TEXT = `📜 *Jerry Terms of Use*

1. Jerry is a tool, not financial advice. Crypto minting and trading can lose money; transactions are irreversible.
2. You are responsible for wallets you import, fees you set, and compliance with local law.
3. Service is provided "as is" without warranty; we may change or suspend features and access (including for abuse).
4. Access plans/codes are non-transferable; on-chain payments are final unless we err.
5. Don't use Jerry for fraud, scams, or to harm others.
By using the bot you accept these terms and the /privacy policy.`;

const DATA_DIR = "./data";
const USER_FILES = ["configs.json", "wallet-groups.json", "seed-wallets.json", "tasks.json", "trackers.json", "access.json", "limits.json"];

/** Remove every record belonging to userId from all JSON stores. Returns list of files touched. */
export function eraseUser(userId, dataDir = DATA_DIR) {
  const id = String(userId); const touched = [];
  for (const f of USER_FILES) {
    const p = path.join(dataDir, f);
    if (!fs.existsSync(p)) continue;
    let d; try { d = JSON.parse(fs.readFileSync(p, "utf-8")); } catch { continue; }
    let changed = false;
    const scrub = (obj) => {
      for (const k of Object.keys(obj)) {
        if (k === id || k.startsWith(`${id}:`)) { delete obj[k]; changed = true; }
        else if (obj[k] && typeof obj[k] === "object" && !Array.isArray(obj[k])) scrub(obj[k]);
      }
    };
    scrub(d);
    if (changed) { fs.writeFileSync(p, JSON.stringify(d, null, 2)); touched.push(f); }
  }
  // Collector submissions made by this user
  const gp = path.join(dataDir, "group-wallets.json");
  if (fs.existsSync(gp)) {
    try {
      const g = JSON.parse(fs.readFileSync(gp, "utf-8")); let ch = false;
      for (const grp of Object.keys(g.submissions || {})) {
        const before = g.submissions[grp].length;
        g.submissions[grp] = g.submissions[grp].filter(s => String(s.userId ?? s.telegramId ?? "") !== id);
        if (g.submissions[grp].length !== before) ch = true;
      }
      if (ch) { fs.writeFileSync(gp, JSON.stringify(g, null, 2)); touched.push("group-wallets.json"); }
    } catch {}
  }
  return touched;
}

/** Summary of what we hold (counts only — never secrets). */
export function describeUserData(userId, dataDir = DATA_DIR) {
  const id = String(userId); const out = {};
  for (const f of USER_FILES) {
    const p = path.join(dataDir, f);
    if (!fs.existsSync(p)) continue;
    try { const d = JSON.parse(fs.readFileSync(p, "utf-8")); if (d[id] !== undefined) out[f] = Array.isArray(d[id]) ? `${d[id].length} record(s)` : "present"; } catch {}
  }
  return out;
}
