import test from "node:test"; import assert from "node:assert/strict"; import fs from "fs";
import { extractAddress, isSlugOnlyOpenSeaLink, detectMintFunctions, parseQty } from "../mintSetup.js";
const A = "0x" + "ab12".repeat(10);
test("extracts CA from raw text and OpenSea item URLs", () => {
  assert.equal(extractAddress(A), A);
  assert.equal(extractAddress(`https://opensea.io/assets/ethereum/${A}/12`), A);
  assert.equal(extractAddress("hello"), null); assert.equal(extractAddress("0x123"), null);
});
test("slug-only OpenSea links are recognised (no address inside)", () => {
  assert.equal(isSlugOnlyOpenSeaLink("https://opensea.io/collection/azuki"), true);
  assert.equal(isSlugOnlyOpenSeaLink(`https://opensea.io/assets/ethereum/${A}/1`), false);
});
test("mint function detection from bytecode, in priority order", () => {
  const sel = { "mint(uint256)": "0xa0712d68", "publicMint(uint256)": "0x2db11544", "mint()": "0x1249c58b" };
  assert.deepEqual(detectMintFunctions("0x6080a0712d68...2db11544", sel), ["mint(uint256)", "publicMint(uint256)"]);
  assert.deepEqual(detectMintFunctions("0x6080", sel), []);
});
test("qty parsing is bounded", () => { assert.equal(parseQty("5"), 5); assert.equal(parseQty("0"), 1); assert.equal(parseQty("999"), 1); assert.equal(parseQty("x"), 1); });
test("dashboard includes OpenSea Mint Setup, Turbo toggle, and keeps command menu", () => {
  const t = fs.readFileSync(new URL("../telegram.js", import.meta.url), "utf-8");
  assert.ok(t.includes("registerCommandMenu") && fs.existsSync(new URL("../commands.js", import.meta.url)));
  assert.match(t, /runMintSetup/);
  const kb = fs.readFileSync(new URL("../keyboards.js", import.meta.url), "utf-8");
  assert.match(kb, /callback_data: "opensea_setup"/); assert.match(kb, /callback_data: "toggle_turbo"/);
});
