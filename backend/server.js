// ── server.js ── Jerry Bot Auth Backend + static site ──────────────────────
import "dotenv/config";
import express   from "express";
import cors      from "cors";
import helmet    from "helmet";
import rateLimit from "express-rate-limit";
import path      from "path";
import { fileURLToPath } from "url";
import crypto    from "crypto";
import authRoutes from "./routes/auth.js";
import db         from "./db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app  = express();
const PORT = process.env.PORT || 3001;
const PROD = process.env.NODE_ENV === "production";

if (PROD && (!process.env.FRONTEND_URL || process.env.FRONTEND_URL === "*"))
  throw new Error("FRONTEND_URL must be set to your exact site origin in production (no wildcard CORS).");

app.set("trust proxy", 1);                 // behind Caddy/nginx → correct client IPs for rate limits
app.disable("x-powered-by");

// ── Request id + access log (no bodies, no tokens) ─────────────────────────
app.use((req, res, next) => {
  req.id = crypto.randomUUID(); res.setHeader("X-Request-Id", req.id);
  const t0 = Date.now();
  res.on("finish", () => { if (req.path.startsWith("/api")) console.log(JSON.stringify({ t: new Date().toISOString(), id: req.id, m: req.method, p: req.path, s: res.statusCode, ms: Date.now() - t0 })); });
  next();
});

// ── Security headers (CSP allows the page's inline script + Google Fonts) ──
app.use(helmet({
  contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"],
    scriptSrc:  ["'self'", "'unsafe-inline'"],
    styleSrc:   ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    fontSrc:    ["'self'", "https://fonts.gstatic.com"],
    imgSrc:     ["'self'", "data:"],
    connectSrc: ["'self'"],
    frameAncestors: ["'none'"], objectSrc: ["'none'"], baseUri: ["'self'"],
  } },
  hsts: PROD ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
}));

app.use(cors({
  origin: process.env.FRONTEND_URL ? process.env.FRONTEND_URL.split(",") : false, // same-origin only unless configured
  methods: ["GET", "POST", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
}));
app.use(express.json({ limit: "10kb" }));

// ── Rate limits ────────────────────────────────────────────────────────────
const mk = (windowMs, max, error) => rateLimit({ windowMs, max, message: { ok: false, error }, standardHeaders: true, legacyHeaders: false });
app.use(mk(15 * 60_000, 300, "Too many requests. Slow down."));
app.use("/api/auth", mk(15 * 60_000, 30, "Too many auth attempts. Try again in 15 minutes."));
app.use("/api/auth/verify-otp", mk(15 * 60_000, 10, "Too many code attempts."));
app.use("/api/auth/resend-otp", mk(60 * 60_000, 5, "Too many code requests. Try later."));

// ── API (never cached) ─────────────────────────────────────────────────────
app.use("/api", (req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
app.use("/api/auth", authRoutes);

app.get("/api/health", (req, res) => {
  let dbOk = false; try { db.prepare("SELECT 1").get(); dbOk = true; } catch {}
  res.status(dbOk ? 200 : 503).json({ ok: dbOk, service: "Jerry Bot API", db: dbOk, time: new Date().toISOString() });
});

// ── Static site: long cache for assets, revalidate HTML ────────────────────
app.use(express.static(path.join(__dirname, "public"), {
  extensions: ["html"], etag: true,
  setHeaders: (res, file) => {
    if (/\.(svg|png|webp|ico|woff2?)$/.test(file)) res.setHeader("Cache-Control", "public, max-age=604800, immutable");
    else res.setHeader("Cache-Control", "no-cache");        // HTML/XML/txt: always revalidate (ETag)
  },
}));

app.use((req, res) => {
  if (req.path.startsWith("/api")) return res.status(404).json({ ok: false, error: `Route ${req.path} not found` });
  res.status(404).sendFile(path.join(__dirname, "public", "404.html"));
});

app.use((err, req, res, next) => {
  console.error(JSON.stringify({ t: new Date().toISOString(), id: req.id, error: err.message }));
  if (process.env.ERROR_WEBHOOK_URL) fetch(process.env.ERROR_WEBHOOK_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: `Jerry API error [${req.id}]: ${err.message}` }) }).catch(() => {});
  res.status(500).json({ ok: false, error: "Internal server error", requestId: req.id });
});

app.listen(PORT, () => console.log(`🤖 Jerry Bot API on :${PORT}  (health: /api/health)`));
export default app;
