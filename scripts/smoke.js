// Post-deploy smoke test: node scripts/smoke.js [baseUrl]   (default http://localhost:8080)
const base = process.argv[2] || `http://localhost:${process.env.HEALTH_PORT || 8080}`;
let fail = 0;
for (const [p, code] of [["/health", 200], ["/ready", 200], ["/nope", 404]]) {
  try { const r = await fetch(base + p, { signal: AbortSignal.timeout(5000) }); const ok = r.status === code; console.log(ok ? "✔" : "✖", p, r.status); if (!ok) fail++; }
  catch (e) { console.log("✖", p, e.message); fail++; }
}
process.exit(fail ? 1 : 0);
