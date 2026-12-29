import test from "node:test"; import assert from "node:assert/strict";
import { probeRpcs, broadcastEverywhere, waitUntil, waitForBlock, safeMaxFee, rpcFastest } from "../turbo.js";
const delay = (ms) => new Promise(r => setTimeout(r, ms));
// mock endpoints: behaviour keyed by URL
const mk = (map) => async (url, o) => { const b = JSON.parse(o.body); const h = map[url]; await delay(h.ms || 0);
  if (h.fail) throw new Error("net"); return { ok: true, json: async () => h.reply(b) }; };
test("probe drops dead RPCs and sorts fastest first", async () => {
  const f = mk({ a: { ms: 40, reply: () => ({ result: "0x1" }) }, b: { ms: 5, reply: () => ({ result: "0x1" }) }, c: { fail: true } });
  assert.deepEqual((await probeRpcs(["a", "b", "c"], { fetchImpl: f })).map(x => x.url), ["b", "a"]);
});
test("broadcast resolves on FASTEST endpoint, not the slowest", async () => {
  const f = mk({ slow: { ms: 300, reply: () => ({ result: "0xslow" }) }, fast: { ms: 5, reply: () => ({ result: "0xfast" }) } });
  const t0 = Date.now(); const { first } = broadcastEverywhere(["slow", "fast"], "0xraw", { fetchImpl: f }); const ack = await first;
  assert.equal(ack.url, "fast"); assert.ok(Date.now() - t0 < 150);
});
test("broadcast tolerates one failing RPC; 'already known' counts as success; all-fail rejects", async () => {
  const f1 = mk({ x: { fail: true }, y: { reply: () => ({ result: "0xok" }) } });
  assert.equal((await broadcastEverywhere(["x", "y"], "0xr", { fetchImpl: f1 }).first).hash, "0xok");
  const f2 = mk({ x: { reply: () => ({ error: { message: "already known" } }) } });
  await assert.doesNotReject(broadcastEverywhere(["x"], "0xr", { fetchImpl: f2 }).first);
  const f3 = mk({ x: { reply: () => ({ error: { message: "nonce too low" } }) }, y: { fail: true } });
  await assert.rejects(broadcastEverywhere(["x", "y"], "0xr", { fetchImpl: f3 }).first, /All endpoints rejected/);
});
test("all() reports every endpoint's outcome for metrics", async () => {
  const f = mk({ x: { reply: () => ({ result: "0x1" }) }, y: { fail: true } });
  const { first, all } = broadcastEverywhere(["x", "y"], "0xr", { fetchImpl: f }); await first; const rs = await all;
  assert.equal(rs.length, 2); assert.ok(rs.find(r => r.error));
});
test("waitUntil hits the target within a few ms and honours lead time", async () => {
  const target = Date.now() + 120; const lag = await waitUntil(target);
  assert.ok(lag >= 0 && lag < 15, `lag ${lag}`);
  const t2 = Date.now() + 120; const lag2 = await waitUntil(t2, { leadMs: 50 }); assert.ok(Date.now() < t2 - 30, "fired early by lead");
});
test("waitForBlock returns when head reaches target-1", async () => {
  let head = 100; const f = async (u, o) => ({ ok: true, json: async () => ({ result: "0x" + (head++).toString(16) }) });
  const got = await waitForBlock(["u"], 105, { fetchImpl: f, intervalMs: 1 }); assert.equal(got, 104);
});
test("waitForBlock times out", async () => { const f = async () => ({ ok: true, json: async () => ({ result: "0x1" }) }); await assert.rejects(waitForBlock(["u"], 999, { fetchImpl: f, intervalMs: 1, timeoutMs: 30 }), /timed out/); });
test("rpcFastest picks the quickest good answer", async () => {
  const f = mk({ a: { ms: 100, reply: () => ({ result: "A" }) }, b: { ms: 1, reply: () => ({ result: "B" }) } });
  assert.equal(await rpcFastest(["a", "b"], "m", [], { fetchImpl: f }), "B");
});
test("safeMaxFee: raises to survive base-fee spikes, never lowers user cap", () => {
  assert.equal(safeMaxFee(10n, 100n, 2n), 202n); assert.equal(safeMaxFee(1000n, 100n, 2n), 1000n);
});
