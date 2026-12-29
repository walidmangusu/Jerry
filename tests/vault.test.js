import test from "node:test"; import assert from "node:assert/strict";
import { sandbox } from "./helpers.js"; sandbox();
const { vaultPin } = await import("../ops/vault.js");
test("vault refuses missing/weak secret", () => { delete process.env.VAULT_SECRET; assert.throws(() => vaultPin("1")); process.env.VAULT_SECRET = "short"; assert.throws(() => vaultPin("1")); });
test("vault pin is per-user, deterministic, secret-dependent", () => {
  process.env.VAULT_SECRET = "a".repeat(40);
  assert.equal(vaultPin("1"), vaultPin("1")); assert.notEqual(vaultPin("1"), vaultPin("2"));
  const p = vaultPin("1"); process.env.VAULT_SECRET = "b".repeat(40); assert.notEqual(p, vaultPin("1"));
  assert.notEqual(vaultPin("1"), "jerry");
});
