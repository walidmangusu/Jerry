// ── ops/logger.js ──────────────────────────────────────────────────────────
//  Structured JSON logs with secret redaction + error tracking.
//  Errors go to ./data/errors.log, an optional webhook (ERROR_WEBHOOK_URL, e.g.
//  Sentry-compatible relay/Discord/Slack) and an optional admin callback.
import fs from "fs";

const PATTERNS = [
  [/\b0x[a-fA-F0-9]{64}\b/g, "[REDACTED_PRIVKEY]"],
  [/\b(?:[a-z]{3,8}\s+){11,23}[a-z]{3,8}\b/g, "[REDACTED_SEED?]"],
  [/\b\d{8,10}:[A-Za-z0-9_-]{30,}\b/g, "[REDACTED_BOT_TOKEN]"],
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, "[REDACTED_API_KEY]"],
];
export function redact(str) {
  let s = String(str ?? "");
  for (const [re, rep] of PATTERNS) s = s.replace(re, rep);
  return s;
}

const LOG_FILE = process.env.ERROR_LOG_FILE || "./data/errors.log";
let adminNotify = null;
export function setAdminNotifier(fn) { adminNotify = fn; }

export function log(level, msg, meta = {}) {
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg: redact(msg), ...JSON.parse(redact(JSON.stringify(meta))) });
  (level === "error" ? console.error : console.log)(line);
  return line;
}

export async function trackError(err, context = {}) {
  const entry = {
    t: new Date().toISOString(),
    message: redact(err?.message || err),
    stack: redact(err?.stack || "").split("\n").slice(0, 6).join("\n"),
    context: JSON.parse(redact(JSON.stringify(context))),
  };
  try {
    fs.mkdirSync("./data", { recursive: true });
    fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + "\n");
  } catch {}
  const url = process.env.ERROR_WEBHOOK_URL;
  if (url) {
    try {
      await fetch(url, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: `Jerry error: ${entry.message}`, ...entry }), signal: AbortSignal.timeout(5000) });
    } catch {}
  }
  try { adminNotify?.(`⚠️ Jerry error: ${entry.message}`); } catch {}
  return entry;
}

export function installGlobalHandlers() {
  process.on("unhandledRejection", (r) => trackError(r instanceof Error ? r : new Error(String(r)), { type: "unhandledRejection" }));
  process.on("uncaughtException", (e) => trackError(e, { type: "uncaughtException" }));
}
