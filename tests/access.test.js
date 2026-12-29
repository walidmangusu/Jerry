import test from "node:test"; import assert from "node:assert/strict";
import { sandbox } from "./helpers.js"; sandbox();
process.env.ADMIN_IDS = "999"; process.env.PAYMENT_WALLET_ADDRESS = "0x" + "ab".repeat(20);
const ac = await import("../accessControl.js");
const H1 = "0x" + "1".repeat(64);
const mockFetch = (value, to = process.env.PAYMENT_WALLET_ADDRESS, status = "0x1") => async (url) => ({ json: async () => ({ result: url.includes("Receipt") ? { status } : { to, value: "0x" + BigInt(value).toString(16) } }) });
test("no access by default; admin bypass", () => { assert.equal(ac.hasAccess("1"), false); assert.equal(ac.hasAccess("999"), true); });
test("trial works once and expires", () => {
  assert.equal(ac.startTrial("2").ok, true); assert.equal(ac.hasAccess("2"), true);
  assert.equal(ac.startTrial("2").ok, false); assert.equal(ac.hasAccess("2", Date.now() + 4 * 86400000), false);
});
test("code redeem is single-use and validates format", () => {
  const c = ac.generateCode("basic"); assert.match(c, /^[A-F0-9]{8}$/);
  assert.equal(ac.redeemCode("3", "zzz").ok, false); assert.equal(ac.redeemCode("3", c).ok, true);
  assert.equal(ac.hasAccess("3"), true); assert.equal(ac.redeemCode("4", c).ok, false);
});
test("payment: valid tx grants plan; replay by another user rejected", async () => {
  const wei = 5n * 10n ** 15n; // 0.005 ETH
  const r = await ac.verifyPayment("5", H1, { fetchImpl: mockFetch(wei) }); assert.equal(r.ok, true); assert.equal(r.plan, "basic");
  const r2 = await ac.verifyPayment("6", H1, { fetchImpl: mockFetch(wei) }); assert.equal(r2.ok, false); assert.equal(ac.hasAccess("6"), false);
});
test("payment: wrong recipient, too little, failed tx, bad hash rejected", async () => {
  const H = (n) => "0x" + String(n).repeat(64);
  assert.equal((await ac.verifyPayment("7", H(2), { fetchImpl: mockFetch(10n ** 16n, "0x" + "cd".repeat(20)) })).ok, false);
  assert.equal((await ac.verifyPayment("7", H(3), { fetchImpl: mockFetch(10n ** 12n) })).ok, false);
  assert.equal((await ac.verifyPayment("7", H(4), { fetchImpl: mockFetch(10n ** 16n, undefined, "0x0") })).ok, false);
  assert.equal((await ac.verifyPayment("7", "nope")).ok, false);
});
test("amount maps to the right plan", () => { assert.equal(ac.planForAmount(25n * 10n ** 15n), "lifetime"); assert.equal(ac.planForAmount(12n * 10n ** 15n), "pro"); assert.equal(ac.planForAmount(1n), null); });
