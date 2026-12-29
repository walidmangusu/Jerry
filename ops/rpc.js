// ── ops/rpc.js ─────────────────────────────────────────────────────────────
//  JSON-RPC and HTTP fallback: try each endpoint in order with a timeout and
//  return the first good answer. Chain RPC lists come from env (comma-separated).
export const RPC_LISTS = {
  ETH:      (process.env.ETH_RPC      || "https://eth.llamarpc.com,https://rpc.ankr.com/eth,https://cloudflare-eth.com").split(","),
  BASE:     (process.env.BASE_RPC     || "https://mainnet.base.org,https://base.llamarpc.com").split(","),
  POLYGON:  (process.env.POLYGON_RPC  || "https://polygon-rpc.com,https://rpc.ankr.com/polygon").split(","),
  ARBITRUM: (process.env.ARBITRUM_RPC || "https://arb1.arbitrum.io/rpc,https://rpc.ankr.com/arbitrum").split(","),
};

export async function rpcCall(urls, method, params = [], { timeoutMs = 6000, fetchImpl = fetch } = {}) {
  const errors = [];
  for (const url of urls.map(u => u.trim()).filter(Boolean)) {
    try {
      const res = await fetchImpl(url, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      if (j.error) throw new Error(j.error.message || "rpc error");
      return j.result;
    } catch (e) { errors.push(`${url}: ${e.message}`); }
  }
  throw new Error(`All RPC endpoints failed → ${errors.join(" | ")}`);
}
