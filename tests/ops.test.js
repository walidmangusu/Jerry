import test from "node:test"; import assert from "node:assert/strict"; import fs from "fs";
import { sandbox } from "./helpers.js"; sandbox();
const { redact } = await import("../ops/logger.js");
const lim = await import("../ops/limits.js");
const { backupNow, restore, listBackups } = await import("../ops/backup.js");
const { eraseUser, describeUserData } = await import("../ops/legal.js");
const { rpcCall } = await import("../ops/rpc.js");
const { handler } = await import("../ops/health.js");
const an = await import("../ops/analytics.js");

test("logger redacts private keys, bot tokens, API keys", () => {
  const s = redact(`k=0x${"a".repeat(64)} t=123456789:${"A".repeat(35)} sk-${"b".repeat(30)}`);
  assert.ok(!s.includes("aaaa") && !s.includes("AAAA") && !s.includes("bbbb"));
});
test("rate limiter trips after max", () => { lim._resetRate(); let t = false; for (let i = 0; i < 25; i++) t = lim.rateLimited("u", { max: 20, now: 1000 }); assert.equal(t, true); assert.equal(lim.rateLimited("u", { max: 20, now: 99999 }), false); });
test("spend caps enforced and accumulate", () => {
  process.env.MAX_DAILY_SPEND_ETH = "0.05"; process.env.MAX_TX_VALUE_ETH = "0.02";
  assert.equal(lim.checkSpend("a", 10n ** 16n, 10n ** 16n).ok, true);
  assert.equal(lim.checkSpend("a", 10n ** 17n, 3n * 10n ** 16n).ok, false); // per-tx cap
  lim.recordSpend("a", 4n * 10n ** 16n); assert.equal(lim.checkSpend("a", 2n * 10n ** 16n, 10n ** 16n).ok, false); // daily cap
});
test("AI token budget decreases", () => { const b = lim.tokensLeft("z", 1000); lim.recordTokens("z", 400); assert.equal(lim.tokensLeft("z", 1000), b - 400); });
test("backup, corrupt-safe restore, retention", () => {
  fs.mkdirSync("data", { recursive: true }); fs.writeFileSync("data/x.json", '{"a":1}');
  const d = backupNow({ keep: 2 }); fs.writeFileSync("data/x.json", '{"a":2}');
  restore(d.split("/").pop()); assert.equal(JSON.parse(fs.readFileSync("data/x.json")).a, 1);
  assert.throws(() => restore("../etc"));
  for (let i = 0; i < 3; i++) backupNow({ keep: 2 }); assert.ok(listBackups().length <= 3);
});
test("eraseUser removes user records everywhere, keeps others", () => {
  fs.writeFileSync("data/configs.json", JSON.stringify({ "1": { a: 1 }, "2": { a: 2 } }));
  fs.writeFileSync("data/trackers.json", JSON.stringify({ "1:0xabc:eth": {}, "2:0xdef:eth": {} }));
  fs.writeFileSync("data/seed-wallets.json", JSON.stringify({ "1": [{ encrypted: "x" }] }));
  assert.ok(Object.keys(describeUserData("1")).length >= 2);
  const t = eraseUser("1"); assert.ok(t.includes("configs.json") && t.includes("seed-wallets.json"));
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync("data/configs.json"))), ["2"]);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync("data/trackers.json"))), ["2:0xdef:eth"]);
  assert.equal(Object.keys(describeUserData("1")).length, 0);
});
test("rpc falls back to the next endpoint", async () => {
  const f = async (u) => u.includes("bad") ? { ok: false, status: 500 } : { ok: true, json: async () => ({ result: "0x10" }) };
  assert.equal(await rpcCall(["http://bad", "http://good"], "eth_blockNumber", [], { fetchImpl: f }), "0x10");
  await assert.rejects(rpcCall(["http://bad"], "x", [], { fetchImpl: f }), /All RPC endpoints failed/);
});
test("health endpoints", () => {
  const out = (path, headers = {}) => { let r = {}; handler({ method: "GET", url: path, headers }, { writeHead: (c) => (r.c = c), end: (b) => (r.b = b) }); return r; };
  assert.equal(out("/health").c, 200); assert.equal(out("/ready").c, 200); assert.equal(out("/nope").c, 404);
  process.env.HEALTH_TOKEN = "t"; assert.equal(out("/metrics").c, 401); assert.equal(out("/metrics", { authorization: "Bearer t" }).c, 200);
});
test("analytics stores no raw user id", () => { an.track("start", 123456); const raw = fs.readFileSync("data/analytics.json", "utf-8"); assert.ok(!raw.includes("123456")); assert.equal(an.summary(1).totals.start, 1); });
