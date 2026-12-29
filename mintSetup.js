// ── mintSetup.js ── pure helpers for the OpenSea / contract-address mint setup ─
//  (no network, no ethers → unit-testable)

/** Pull an EVM contract address out of free text or an OpenSea URL. */
export function extractAddress(text) {
  const m = String(text || "").match(/0x[a-fA-F0-9]{40}\b/);
  return m ? m[0] : null;
}

/** True for opensea.io links that carry only a collection slug (no 0x address). */
export function isSlugOnlyOpenSeaLink(text) {
  return /opensea\.io\/(collection|[a-z0-9_-]+\/collection)\//i.test(text || "") && !extractAddress(text);
}

/**
 * Which known mint functions does this contract's bytecode appear to contain?
 * `sigToSelector` = { "mint(uint256)": "0xa0712d68", ... } (built with ethers.id at runtime).
 * Returns signatures in priority order. This is a HEURISTIC (selector present in bytecode).
 */
export const MINT_PRIORITY = ["mint(uint256)", "publicMint(uint256)", "mint()", "mint(address,uint256)", "safeMint(address)"];
export function detectMintFunctions(codeHex, sigToSelector) {
  const code = String(codeHex || "").toLowerCase().replace(/^0x/, "");
  return MINT_PRIORITY.filter(sig => sigToSelector[sig] && code.includes(sigToSelector[sig].replace(/^0x/, "").toLowerCase()));
}

export const QTY_CHOICES = [1, 2, 3, 5, 10];
export function parseQty(n, max = 50) { const q = parseInt(n, 10); return Number.isInteger(q) && q >= 1 && q <= max ? q : 1; }
