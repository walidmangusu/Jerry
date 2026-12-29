import test from "node:test"; import assert from "node:assert/strict";
import { sandbox } from "./helpers.js"; sandbox();
const { COMMANDS, ADMIN_COMMANDS, helpText, registerCommandMenu, isFirstVisit } = await import("../commands.js");
import fs from "fs";
test("telegram limits: names lowercase ≤32 chars, desc 3–256, max 100", () => {
  assert.ok(COMMANDS.length + ADMIN_COMMANDS.length <= 100);
  for (const c of [...COMMANDS, ...ADMIN_COMMANDS]) { assert.match(c.cmd, /^[a-z0-9_]{1,32}$/); assert.ok(c.desc.length >= 3 && c.desc.length <= 256); }
});
test("every menu command has a handler in telegram.js", () => {
  const src = fs.readFileSync(new URL("../telegram.js", import.meta.url), "utf-8");
  for (const c of [...COMMANDS, ...ADMIN_COMMANDS]) assert.ok(new RegExp(`onText\\(/\\^?\\\\/${c.cmd}\\b`).test(src), `no handler for /${c.cmd}`);
});
test("help hides admin commands from non-admins", () => { assert.ok(!helpText(false).includes("/gencode")); assert.ok(helpText(true).includes("/gencode")); });
test("menu registration calls setMyCommands (+ admin scope)", async () => {
  const calls = []; const bot = { setMyCommands: async (...a) => calls.push(a), setChatMenuButton: async () => {} };
  await registerCommandMenu(bot, ["42"]);
  assert.equal(calls[0][0].length, COMMANDS.length); assert.equal(calls[1][1].scope.chat_id, 42); assert.equal(calls[1][0].length, COMMANDS.length + ADMIN_COMMANDS.length);
});
test("first visit true once", () => { assert.equal(isFirstVisit("9"), true); assert.equal(isFirstVisit("9"), false); });
