// ── txEngine.js ────────────────────────────────────────────────────────────
//
//  Transaction engine:
//    - Fee chart generator
//    - Contract call / mint execution
//    - Spam mode (multi-tx + delay)
//    - Flashbot relay support
//    - OpenSea mint helper
//    - Transaction status card formatter
//
// ──────────────────────────────────────────────────────────────────────────

import { ethers } from "ethers";
import crypto     from "crypto";
import { broadcastEverywhere, probeRpcs, waitUntil, waitForBlock, rpcFastest, safeMaxFee } from "./turbo.js";
import { RPC_LISTS } from "./ops/rpc.js";

// ── RPC providers ──────────────────────────────────────────────────────────
const RPCS = {
  "ETH":           process.env.ETH_RPC          || "https://eth.llamarpc.com",
  "ETH-FLASHBOT":  process.env.ETH_RPC          || "https://eth.llamarpc.com",
  "BASE":          process.env.BASE_RPC         || "https://mainnet.base.org",
  "POLYGON":       process.env.POLYGON_RPC      || "https://polygon-rpc.com",
  "ARBITRUM":      process.env.ARBITRUM_RPC     || "https://arb1.arbitrum.io/rpc",
};

const EXPLORERS = {
  "ETH":           "https://etherscan.io",
  "ETH-FLASHBOT":  "https://etherscan.io",
  "BASE":          "https://basescan.org",
  "POLYGON":       "https://polygonscan.com",
  "ARBITRUM":      "https://arbiscan.io",
};

export function getProvider(chain = "ETH") {
  return new ethers.JsonRpcProvider(RPCS[chain] || RPCS.ETH);
}

// ── Fee chart (matches the video table exactly) ────────────────────────────
export async function generateFeeChart(chain = "ETH", gasLimit = 350000) {
  let baseGwei = "N/A";
  try {
    const provider = getProvider(chain);
    const fee      = await provider.getFeeData();
    baseGwei = fee.gasPrice
      ? parseFloat(ethers.formatUnits(fee.gasPrice, "gwei")).toFixed(4)
      : "N/A";
  } catch {}

  // Build gwei table from 2 to 20 in steps of 2
  const rows = [];
  for (let gwei = 2; gwei <= 20; gwei += 2) {
    const ethCost = (gwei * gasLimit * 1e-9).toFixed(6);
    rows.push(`${gwei.toFixed(3).padEnd(7)} ${ethCost} ETH`);
  }

  return (
    `\`\`\`\n` +
    `Contract Interactor\n` +
    `Gas Limit: ${gasLimit}\n` +
    `${"Gwei".padEnd(8)} ETH Cost\n` +
    `${"─".repeat(26)}\n` +
    rows.join("\n") +
    `\n\n* tx fee only, without mint cost\n\`\`\`\n` +
    `Fee chart · ${baseGwei} gwei · ${gasLimit} gas limit`
  );
}

// ── Task ID generator ──────────────────────────────────────────────────────
function makeTaskId() {
  return crypto.randomBytes(4).toString("hex");
}

// ── Transaction status card formatter (matches video) ─────────────────────
export function formatTxStatus({ taskId, ca, chain, success, failed, pending, fired }) {
  const chainLabel = chain || "ETH";
  const trigger    = fired ? "FIRED" : "PENDING";
  const caShort    = ca ? `${ca.slice(0,8)}...${ca.slice(-4)}` : "N/A";

  return (
    `\`${chainLabel}\` \`INSTANT\` \`${trigger}\`\n\n` +
    `**Transaction Status**\n\n` +
    `Task \`${taskId}\` · CA \`${caShort}\`\n\n` +
    `SUCCESS: \`${success}\`   FAILED: \`${failed}\`   PENDING: \`${pending}\``
  );
}

// ── Flashbots relay ────────────────────────────────────────────────────────
async function sendFlashbots(wallet, signedTx, provider) {
  try {
    const block = await provider.getBlockNumber();
    const body  = JSON.stringify({
      jsonrpc: "2.0", id: 1,
      method: "eth_sendBundle",
      params: [{
        txs:         [signedTx],
        blockNumber: `0x${(block + 1).toString(16)}`,
      }],
    });
    const sig = await wallet.signMessage(ethers.id(body));
    const res = await fetch("https://relay.flashbots.net", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Flashbots-Signature": `${wallet.address}:${sig}`,
      },
      body,
    });
    const data = await res.json();
    return data.result || null;
  } catch (e) {
    console.error("Flashbots error:", e.message);
    return null;
  }
}

// ── Core fire function ─────────────────────────────────────────────────────
async function fireSingleTx(wallet, cfg, taskId) {
  const provider    = wallet.provider;
  const value       = ethers.parseEther(cfg.payable || "0");
  const gasPrice    = ethers.parseUnits(String(cfg.mintingGwei), "gwei");
  const priorityFee = ethers.parseUnits(String(cfg.priorityGwei), "gwei");

  // Build calldata
  let data = "0x";
  if (cfg.params) {
    data = cfg.params.startsWith("0x") ? cfg.params : `0x${cfg.params}`;
  }

  const nonce = await provider.getTransactionCount(wallet.address, "latest");

  const txRequest = {
    to:                   cfg.ca,
    value,
    data,
    gasLimit:             BigInt(cfg.gasLimit),
    maxFeePerGas:         gasPrice + priorityFee,
    maxPriorityFeePerGas: priorityFee,
    nonce,
    chainId:              (await provider.getNetwork()).chainId,
  };

  const useFlashbot = cfg.chain === "ETH-FLASHBOT";

  if (useFlashbot) {
    const signedTx = await wallet.signTransaction(txRequest);
    const result   = await sendFlashbots(wallet, signedTx, provider);
    if (result) {
      return { success: true, txHash: ethers.keccak256(signedTx), flashbot: true };
    }
    // Fallback to normal
  }

  const tx      = await wallet.sendTransaction(txRequest);
  const receipt = await tx.wait(1);
  return {
    success:  receipt.status === 1,
    txHash:   receipt.hash,
    gasUsed:  receipt.gasUsed.toString(),
    flashbot: false,
  };
}

// ── Spam mode fire ─────────────────────────────────────────────────────────
export async function fireTransactions({ signers, cfg, onUpdate }) {
  const taskId  = makeTaskId();
  const results = { success: 0, failed: 0, pending: signers.length };

  // Initial status
  onUpdate({ taskId, ca: cfg.ca, chain: cfg.chain, ...results, fired: false });

  const fires = signers.map(async (wallet, i) => {
    if (cfg.delayMs > 0) {
      await new Promise(r => setTimeout(r, cfg.delayMs * i));
    }

    try {
      const result = await fireSingleTx(wallet, cfg, taskId);
      if (result.success) { results.success++; results.failed = 0; }
      else                { results.failed++; }
    } catch (err) {
      console.error(`Tx ${i + 1} failed:`, err.message);
      results.failed++;
    } finally {
      results.pending--;
      onUpdate({ taskId, ca: cfg.ca, chain: cfg.chain, ...results, fired: true });
    }
  });

  await Promise.allSettled(fires);
  return results;
}

// ── OpenSea / contract-address mint setup ──────────────────────────────────
//  Reads the contract on-chain, guesses the mint function from its bytecode,
//  reads the price if exposed, and returns a config patch. HEURISTIC: always
//  tell the user to verify on the explorer before firing.
import { detectMintFunctions, MINT_PRIORITY } from "./mintSetup.js";

const PRICE_GETTERS = ["mintPrice", "price", "cost", "PRICE", "MINT_PRICE", "publicPrice", "mintCost"];
const SIGS = {
  "mint(uint256)": "mint(uint256)", "publicMint(uint256)": "publicMint(uint256)", "mint()": "mint()",
  "mint(address,uint256)": "mint(address,uint256)", "safeMint(address)": "safeMint(address)",
};

export async function buildOpenSeaMint(ca, quantity = 1, { chain = "ETH", recipient = null } = {}) {
  const provider = getProvider(chain);
  const out = { ca, module: "OpenSea", gasLimit: 250000, name: null, warnings: [], mintFn: null, payable: "0", params: null };

  let code = "0x";
  try { code = await provider.getCode(ca); } catch { out.warnings.push("Couldn't read the contract (RPC error)."); }
  if (code === "0x") { out.warnings.push("No contract code at this address on " + chain + " — wrong chain or address?"); }

  const selectors = Object.fromEntries(Object.keys(SIGS).map(sig => [sig, ethers.id(sig).slice(0, 10)]));
  const found = detectMintFunctions(code, selectors);
  out.mintFn = found[0] || null;
  if (!out.mintFn) out.warnings.push("No standard mint function found. Set Method ID / Params manually.");

  try { out.name = await new ethers.Contract(ca, ["function name() view returns (string)"], provider).name(); } catch {}

  // price per token
  let unit = null;
  for (const g of PRICE_GETTERS) {
    try { unit = await new ethers.Contract(ca, [`function ${g}() view returns (uint256)`], provider)[g](); break; } catch {}
  }
  if (unit === null) out.warnings.push("Mint price not readable — set Payable manually (0 = free mint).");
  else out.payable = ethers.formatEther(unit * BigInt(quantity));

  if (out.mintFn) {
    const iface = new ethers.Interface([`function ${out.mintFn}`]);
    const fname = out.mintFn.split("(")[0];
    let args = [];
    if (out.mintFn === "mint(uint256)" || out.mintFn === "publicMint(uint256)") args = [quantity];
    else if (out.mintFn === "mint(address,uint256)") { if (!recipient) out.warnings.push("Needs a recipient wallet — import/generate one first."); args = [recipient || ethers.ZeroAddress, quantity]; }
    else if (out.mintFn === "safeMint(address)") { if (!recipient) out.warnings.push("Needs a recipient wallet — import/generate one first."); args = [recipient || ethers.ZeroAddress]; }
    out.params = iface.encodeFunctionData(out.mintFn, args);
    out.methodId = out.params.slice(0, 10);
  }
  return out;
}


// ════════════════════════════════════════════════════════════════════════════
//  ⚡ TURBO MINTER
//   prepareTurbo(): do ALL slow work BEFORE the trigger — probe RPCs, fetch nonces /
//                   chain id / base fee, simulate, and pre-sign every tx.
//   fireTurbo():    wait for the trigger (latency-compensated), then broadcast the
//                   pre-signed raw txs to every RPC + (ETH) Flashbots at once.
//                   Nothing is awaited on the critical path except the broadcast.
// ════════════════════════════════════════════════════════════════════════════
const rpcChain = (chain) => (chain === "ETH-FLASHBOT" ? "ETH" : chain);

export async function prepareTurbo({ signers, cfg }) {
  const chain = rpcChain(cfg.chain);
  const extra = (process.env.PRIVATE_RELAYS || "").split(",").map(x => x.trim()).filter(Boolean);   // optional private/builder RPCs
  const probed = await probeRpcs([...(RPC_LISTS[chain] || RPC_LISTS.ETH), ...extra]);
  if (!probed.length) throw new Error("No RPC endpoint reachable.");
  const urls = probed.map(p => p.url);
  const provider = signers[0].provider;

  const [net, block] = await Promise.all([provider.getNetwork(), provider.getBlock("latest")]);
  const baseFee  = block?.baseFeePerGas ?? 0n;
  const priority = ethers.parseUnits(String(cfg.priorityGwei), "gwei");
  const userMax  = ethers.parseUnits(String(cfg.mintingGwei), "gwei") + priority;
  const maxFee   = baseFee ? safeMaxFee(userMax, baseFee, priority) : userMax;
  const value    = ethers.parseEther(String(cfg.payable || "0"));
  const data     = cfg.params ? (cfg.params.startsWith("0x") ? cfg.params : `0x${cfg.params}`) : "0x";

  const txs = await Promise.all(signers.map(async (wallet) => {
    const nonce = await provider.getTransactionCount(wallet.address, "pending");
    const req = { type: 2, to: cfg.ca, value, data, gasLimit: BigInt(cfg.gasLimit), maxFeePerGas: maxFee, maxPriorityFeePerGas: priority, nonce, chainId: net.chainId };
    let simulated = "ok";
    try { await provider.call({ from: wallet.address, to: cfg.ca, data, value }); } catch (e) { simulated = `revert: ${String(e.shortMessage || e.message).slice(0, 80)}`; }
    return { address: wallet.address, raw: await wallet.signTransaction(req), simulated };
  }));
  return { urls, rtts: probed, txs, headBlock: block?.number ?? 0, signer0: signers[0], chain };
}

export async function fireTurbo({ prepared, cfg, onUpdate }) {
  const { urls, txs, headBlock, signer0 } = prepared;
  const taskId = makeTaskId();
  const res = { success: 0, failed: 0, pending: txs.length, hashes: [], firstAckMs: null, warnings: [] };
  const emit = (fired) => onUpdate?.({ taskId, ca: cfg.ca, chain: cfg.chain, success: res.success, failed: res.failed, pending: res.pending, fired });
  emit(false);

  // ── Trigger (latency-compensated; fire when head reaches target-1 for block triggers)
  const lead = Math.round((prepared.rtts[0]?.rtt || 0) / 2);
  if (cfg.triggerType === "time" && cfg.triggerValue) await waitUntil(new Date(cfg.triggerValue).getTime(), { leadMs: lead });
  else if (cfg.triggerType === "block" && cfg.triggerValue) await waitForBlock(urls, Number(cfg.triggerValue));

  const delay = Number(cfg.delayMs || 0);
  const t0 = performance.now();
  await Promise.all(txs.map(async (tx, i) => {
    if (delay > 0 && i > 0) await new Promise(r => setTimeout(r, delay * i));
    // Flashbots in parallel with the public broadcast (ETH-FLASHBOT only): next 3 blocks
    if (cfg.chain === "ETH-FLASHBOT") for (let k = 1; k <= 3; k++) sendFlashbotsRaw(signer0, tx.raw, headBlock + k).catch(() => {});
    try {
      const { first, all } = broadcastEverywhere(urls, tx.raw);
      const ack = await first;
      res.hashes.push(ack.hash); if (res.firstAckMs === null) res.firstAckMs = Math.round(performance.now() - t0);
      all.then(() => {}); // metrics settle in background
    } catch (e) { res.failed++; res.pending--; res.warnings.push(String(e.message).slice(0, 120)); emit(true); }
  }));
  emit(true);

  // ── Confirmations tracked AFTER broadcast (off the critical path)
  await Promise.all(res.hashes.map(async (h) => {
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      try { const r = await rpcFastest(urls, "eth_getTransactionReceipt", [h]); if (r) { r.status === "0x1" ? res.success++ : res.failed++; res.pending--; emit(true); return; } } catch {}
      await new Promise(r => setTimeout(r, 800));
    }
    res.pending--; res.warnings.push(`no receipt for ${h.slice(0, 10)}… within 90s`); emit(true);
  }));
  return res;
}

async function sendFlashbotsRaw(wallet, signedTx, blockNumber) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_sendBundle", params: [{ txs: [signedTx], blockNumber: `0x${blockNumber.toString(16)}` }] });
  const sig = await wallet.signMessage(ethers.id(body));
  await fetch("https://relay.flashbots.net", { method: "POST", headers: { "Content-Type": "application/json", "X-Flashbots-Signature": `${wallet.address}:${sig}` }, body, signal: AbortSignal.timeout(4000) });
}
