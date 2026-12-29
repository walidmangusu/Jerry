import test from "node:test"; import assert from "node:assert/strict"; import fs from "fs";
import { hashOtp, safeEqual, requireStrongSecret, newJti } from "../security.js";
test("OTP hash is deterministic, email-bound, secret-bound, never the plain code", () => {
  const h = hashOtp("A@x.com", "123456", "s".repeat(40));
  assert.equal(h, hashOtp("a@x.com", "123456", "s".repeat(40)));
  assert.notEqual(h, hashOtp("b@x.com", "123456", "s".repeat(40)));
  assert.notEqual(h, hashOtp("a@x.com", "123456", "t".repeat(40)));
  assert.ok(!h.includes("123456"));
});
test("safeEqual handles length mismatch", () => { assert.equal(safeEqual("a", "ab"), false); assert.equal(safeEqual("ab", "ab"), true); });
test("weak/missing secrets rejected", () => { assert.throws(() => requireStrongSecret("X", "")); assert.throws(() => requireStrongSecret("X", "your_super_secret_jwt_key_here_padding_padding")); assert.doesNotThrow(() => requireStrongSecret("X", "k".repeat(48))); });
test("jti unique", () => assert.notEqual(newJti(), newJti()));
