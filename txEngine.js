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

// ── OpenSea mint ───────────────────────────────────────────────────────────
export async function buildOpenSeaMint(ca, quantity = 1) {
  // OpenSea Seaport public mint interface
  const ABI = [
    "function mintPublic(address nftContract, uint256 feeRecipient, uint256 minterIfNotPayer, uint256 quantity) payable",
    "function mint(uint256 quantity) payable",
    "function publicMint(uint256 quantity) payable",
  ];

  try {
    const provider = getProvider("ETH");
    const contract = new ethers.Contract(ca, ABI, provider);

    // Try to detect mint price
    let mintPrice = "0";
    try {
      const price = await contract.mintPrice?.();
      if (price) mintPrice = ethers.formatEther(price * BigInt(quantity));
    } catch {}

    // Encode calldata for quantity mint
    const iface    = new ethers.Interface(["function mint(uint256 quantity) payable"]);
    const params   = iface.encodeFunctionData("mint", [quantity]);

    return {
      ca,
      params,
      payable: mintPrice,
      module: "OpenSea",
      gasLimit: 200000,
    };
  } catch (err) {
    // Return generic mint if contract read fails
    const iface  = new ethers.Interface(["function mint(uint256 quantity) payable"]);
    const params = iface.encodeFunctionData("mint", [quantity]);
    return { ca, params, payable: "0", module: "OpenSea", gasLimit: 200000 };
  }
}
