// ── turbo.js ── low-latency primitives for the "Turbo" minter ──────────────
//  Pure (no ethers) so they're unit-testable with a mock fetch.
//  Speed comes from: pre-signed txs, parallel broadcast to every RPC/relay,
//  latency-compensated precise timers, and block-head polling across all RPCs.

const post = (fetchImpl, url, body, timeoutMs) =>
  fetchImpl(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) })
    .then(async r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });

/** Measure round-trip to each RPC; drop dead/slow ones; fastest first. */
export async function probeRpcs(urls, { fetchImpl = fetch, timeoutMs = 2500, now = () => performance.now() } = {}) {
  const res = await Promise.all(urls.map(async (url) => {
    const t0 = now();
    try { const j = await post(fetchImpl, url, { jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }, timeoutMs); if (j.error) throw 0; return { url, rtt: now() - t0 }; }
    catch { return null; }
  }));
  return res.filter(Boolean).sort((a, b) => a.rtt - b.rtt);
}

/**
 * Broadcast one signed tx to ALL endpoints at once. Resolves with the FIRST success;
 * `all` settles later with every endpoint's outcome (for metrics). "already known"
 * counts as success (another endpoint got it there first).
 */
export function broadcastEverywhere(urls, rawTx, { fetchImpl = fetch, timeoutMs = 4000, now = () => performance.now() } = {}) {
  const t0 = now();
  const attempts = urls.map(url =>
    post(fetchImpl, url, { jsonrpc: "2.0", id: 1, method: "eth_sendRawTransaction", params: [rawTx] }, timeoutMs).then(j => {
      if (j.error && !/already known|known transaction|already imported/i.test(j.error.message || "")) throw new Error(j.error.message);
      return { url, hash: j.result || null, ms: now() - t0 };
    }));
  const all = Promise.allSettled(attempts).then(rs => rs.map((r, i) => r.status === "fulfilled" ? r.value : { url: urls[i], error: r.reason?.message || String(r.reason) }));
  const first = Promise.any(attempts).catch(async () => { const rs = await all; throw new Error("All endpoints rejected: " + rs.map(r => `${r.url}: ${r.error}`).join(" | ")); });
  return { first, all };
}

/** Parallel JSON-RPC: first successful answer from any endpoint wins. */
export function rpcFastest(urls, method, params = [], { fetchImpl = fetch, timeoutMs = 3000 } = {}) {
  return Promise.any(urls.map(u => post(fetchImpl, u, { jsonrpc: "2.0", id: 1, method, params }, timeoutMs).then(j => { if (j.error) throw new Error(j.error.message); return j.result; })));
}

/**
 * Sleep until `targetMs` (epoch ms) then spin on setImmediate for sub-ms accuracy.
 * `leadMs` fires early to cancel network latency. Returns lag in ms (≥0 late, <0 early).
 */
export async function waitUntil(targetMs, { leadMs = 0, now = Date.now, sleep = (ms) => new Promise(r => setTimeout(r, ms)), spinMs = 25 } = {}) {
  const t = targetMs - leadMs;
  let rem = t - now();
  while (rem > spinMs) { await sleep(Math.max(1, rem - spinMs)); rem = t - now(); }
  while (now() < t) await new Promise(r => setImmediate(r));
  return now() - t;
}

/**
 * Block trigger: resolve as soon as head ≥ targetBlock-1, so a tx broadcast now
 * lands IN targetBlock. Polls every RPC in parallel (fastest answer wins).
 */
export async function waitForBlock(urls, targetBlock, { intervalMs = 100, timeoutMs = 10 * 60_000, fetchImpl = fetch, sleep = (ms) => new Promise(r => setTimeout(r, ms)), now = Date.now } = {}) {
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    try { const head = parseInt(await rpcFastest(urls, "eth_blockNumber", [], { fetchImpl, timeoutMs: 1500 }), 16); if (head >= targetBlock - 1) return head; } catch {}
    await sleep(intervalMs);
  }
  throw new Error("waitForBlock timed out");
}

/** maxFee that survives a base-fee jump; you only ever PAY baseFee+priority. */
export function safeMaxFee(userMaxFee, baseFee, priority, headroom = 2n) {
  const floor = baseFee * headroom + priority;
  return userMaxFee > floor ? userMaxFee : floor;
}
