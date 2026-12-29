// Post-deploy smoke test against a running server: node scripts/smoke.js [baseUrl]
const base = process.argv[2] || `http://localhost:${process.env.PORT || 3001}`;
let fail = 0; const t = async (name, ok) => { console.log(ok ? "✔" : "✖", name); if (!ok) fail++; };
const get = (p, o) => fetch(base + p, { signal: AbortSignal.timeout(5000), ...o });
await t("GET /api/health 200", (await get("/api/health")).status === 200);
await t("GET / serves HTML", (await get("/")).headers.get("content-type")?.includes("text/html"));
await t("GET /privacy 200", (await get("/privacy")).status === 200);
await t("unknown API route 404 JSON", (await get("/api/nope")).status === 404);
await t("protected route rejects no token", (await get("/api/auth/me")).status === 401);
await t("login rejects bad creds", (await get("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "x@y.com", password: "wrong-password" }) })).status === 401);
const h = (await get("/")).headers; await t("security headers present", !!h.get("content-security-policy") && h.get("x-content-type-options") === "nosniff");
process.exit(fail ? 1 : 0);
