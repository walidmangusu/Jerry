// ── ops/health.js ──────────────────────────────────────────────────────────
//  Tiny HTTP server for uptime monitors (UptimeRobot, BetterStack, etc.)
//    GET /health   → 200 {ok:true,...}     (liveness)
//    GET /ready    → 200/503 data dir writable (readiness)
//    GET /         → OpenSea Free Mints Telegram Mini App
//    GET /api/free-mints → Live & upcoming free mints JSON
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { getFreeMints } from "./freeMints.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINI_APP_HTML_PATH = path.resolve(__dirname, "../public/free-mints.html");

const started = Date.now();
const counters = { updates: 0, errors: 0, latencyMsTotal: 0, latencyCount: 0 };
export function recordUpdate(ms) { counters.updates++; if (ms != null) { counters.latencyMsTotal += ms; counters.latencyCount++; } }
export function recordError() { counters.errors++; }

export function snapshot() {
  const m = process.memoryUsage();
  return {
    ok: true, uptimeSec: Math.round((Date.now() - started) / 1000),
    updates: counters.updates, errors: counters.errors,
    avgLatencyMs: counters.latencyCount ? Math.round(counters.latencyMsTotal / counters.latencyCount) : 0,
    rssMB: Math.round(m.rss / 1048576), node: process.version,
  };
}

export function dataWritable(dir = "./data") {
  try { fs.mkdirSync(dir, { recursive: true }); const f = `${dir}/.probe`; fs.writeFileSync(f, "1"); fs.unlinkSync(f); return true; }
  catch { return false; }
}

export function handler(req, res) {
  const send = (code, obj, extraHeaders = {}) => {
    res.writeHead(code, {
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    });
    res.end(JSON.stringify(obj));
  };

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, OPTIONS",
      "access-control-allow-headers": "accept, content-type",
    });
    return res.end();
  }
  if (req.method !== "GET") return send(405, { ok: false });

  const parsed = new URL(req.url || "/", "http://localhost");
  const reqPath = parsed.pathname;

  if (reqPath === "/health") return send(200, { ok: true, service: "jerry-bot", time: new Date().toISOString() });
  if (reqPath === "/ready") { const ok = dataWritable(); return send(ok ? 200 : 503, { ok }); }
  if (reqPath === "/metrics") {
    const tok = process.env.HEALTH_TOKEN;
    if (tok && req.headers.authorization !== `Bearer ${tok}`) return send(401, { ok: false });
    return send(200, snapshot());
  }
  if (reqPath === "/api/free-mints") {
    const force = parsed.searchParams.get("refresh") === "1";
    const status = parsed.searchParams.get("status") || "all";
    const chain = parsed.searchParams.get("chain") || "all";
    getFreeMints({ force, status, chain })
      .then((data) => send(200, data, { "access-control-allow-origin": "*" }))
      .catch((err) => send(500, { ok: false, error: err.message }, { "access-control-allow-origin": "*" }));
    return;
  }
  if (reqPath === "/" || reqPath === "/free-mints" || reqPath === "/index.html") {
    try {
      const html = fs.readFileSync(MINI_APP_HTML_PATH, "utf-8");
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=60",
        "x-content-type-options": "nosniff",
      });
      return res.end(html);
    } catch {
      return send(404, { ok: false, error: "Mini App HTML not found" });
    }
  }
  return send(404, { ok: false });
}

export function startHealthServer(port = Number(process.env.PORT || process.env.HEALTH_PORT || 8080)) {
  const srv = http.createServer(handler);
  srv.listen(port, () => console.log(`🩺 Health & Mini App server on :${port}`));
  return srv;
}
