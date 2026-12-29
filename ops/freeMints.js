// ── ops/freeMints.js ───────────────────────────────────────────────────────
//  OpenSea Free Mints aggregator + mint-link analyzer
//
//  Live source: OpenSea Drops API v2 (https://api.opensea.io/api/v2/drops)
//    Uses OPENSEA_API_KEY if set; otherwise auto-creates and caches a free
//    7-day instant API key via POST /api/v2/auth/keys.
//  Fallback: Verified OpenSea free-mint snapshot (Dec 28–29, 2026) so the
//    Mini App and /freemints always render real, useful opportunities even if
//    the OpenSea API temporarily rate-limits key creation.
// ──────────────────────────────────────────────────────────────────────────
import fs from "fs";

const OS_API = "https://api.opensea.io/api/v2";
const KEY_FILE = "./data/opensea-key.json";
const CACHE_TTL_MS = 10 * 60 * 1000;
const REFRESH_COOLDOWN_MS = 60 * 1000;

let memCache = null;
let memCacheAt = 0;
let lastManualRefreshAt = 0;

export const SNAPSHOT_UPDATED_AT = "2026-12-28T23:55:00Z";

export const VERIFIED_FALLBACK_MINTS = [
  // ── Live free mints (verified Dec 28, 2026 on OpenSea) ─────────────────
  {
    id: "inkysouls",
    name: "Inky Souls",
    slug: "inkysouls",
    chain: "ethereum",
    chainLabel: "Ethereum",
    status: "live",
    priceLabel: "FREE (gas only)",
    stageLabel: "GTD / Public",
    limitPerWallet: "1 per wallet",
    supply: "See OpenSea",
    mintWindow: "Minting now (listed Dec 28, 2026)",
    description: "Free GTD & allowlist mint stages live on OpenSea; paid public stage follows at 0.0025 ETH.",
    openseaUrl: "https://opensea.io/collection/inkysouls/overview",
    imageUrl: null,
  },
  {
    id: "kageink",
    name: "Kage",
    slug: "kageink",
    chain: "ink",
    chainLabel: "Ink",
    status: "live",
    priceLabel: "FREE (AL) · 0.0013 ETH Pub",
    stageLabel: "NFT Collab Allowlist",
    limitPerWallet: "1 per wallet",
    supply: "See OpenSea",
    mintWindow: "Minting now (listed Dec 28, 2026)",
    description: "Ink-chain collection with a free collab allowlist stage (1/wallet); X collabs 0.0007 ETH, public 0.0013 ETH.",
    openseaUrl: "https://opensea.io/collection/kageink/overview",
    imageUrl: null,
  },
  {
    id: "santaboonft",
    name: "SantaBoo",
    slug: "santaboonft",
    chain: "robinhood",
    chainLabel: "Robinhood Chain",
    status: "live",
    priceLabel: "FREE (gas only)",
    stageLabel: "GTD / Public Sale",
    limitPerWallet: "2 GTD · 1 Public",
    supply: "2,500",
    mintWindow: "Started Dec 25, 2026",
    description: "2,500 holiday gift box NFTs revealing Bronze–Diamond rarity bells tied to $BOO eligibility.",
    openseaUrl: "https://opensea.io/collection/santaboonft/overview",
    imageUrl: null,
  },
  {
    id: "non-quantum",
    name: "Non-Quantum",
    slug: "non-quantum",
    chain: "ink",
    chainLabel: "Ink",
    status: "live",
    priceLabel: "FREE (gas only)",
    stageLabel: "WL & Public Free",
    limitPerWallet: "1 per wallet",
    supply: "Open / Check cap",
    mintWindow: "Live since Dec 22, 2026",
    description: "Ink NFT holder stage, whitelist stage, and free public sale stage (1 per wallet).",
    openseaUrl: "https://opensea.io/collection/non-quantum/overview",
    imageUrl: null,
  },
  {
    id: "blockbound-misfits",
    name: "Blockbound Misfits",
    slug: "blockbound-misfits",
    chain: "ethereum",
    chainLabel: "Ethereum",
    status: "live",
    priceLabel: "FREE (I & II)",
    stageLabel: "Free Mint I / II",
    limitPerWallet: "1 per wallet",
    supply: "1,000 free slots",
    mintWindow: "Check remaining free stages",
    description: "Free Mint I (up to 500 minted) and Free Mint II (up to 1,000 minted); paid public < 0.0001 ETH.",
    openseaUrl: "https://opensea.io/collection/blockbound-misfits/overview",
    imageUrl: null,
  },

  // ── Upcoming free mints (verified Dec 28, 2026 on OpenSea) ─────────────
  {
    id: "inkgoons-nft",
    name: "InkGoons",
    slug: "inkgoons-nft",
    chain: "ink",
    chainLabel: "Ink",
    status: "upcoming",
    priceLabel: "FREE (gas only)",
    stageLabel: "GTD · FCFS · Public",
    limitPerWallet: "1 per wallet",
    supply: "2,222",
    mintWindow: "Minting soon — Dec 29, 2026",
    description: "Full free mint across GTD, FCFS, and Public stages on Ink Chain (limit 1 per wallet).",
    openseaUrl: "https://opensea.io/collection/inkgoons-nft/overview",
    imageUrl: null,
  },
  {
    id: "itiagenesis",
    name: "ITIA Genesis",
    slug: "itiagenesis",
    chain: "ethereum",
    chainLabel: "Ethereum",
    status: "upcoming",
    priceLabel: "FREE (gas only)",
    stageLabel: "GTD · FCFS Allowlist",
    limitPerWallet: "1 per wallet",
    supply: "See OpenSea",
    mintWindow: "Minting soon (listed Dec 28, 2026)",
    description: "Upcoming Genesis drop with free GTD and FCFS allowlist stages on OpenSea.",
    openseaUrl: "https://opensea.io/collection/itiagenesis/overview",
    imageUrl: null,
  },
  {
    id: "beadpunks-forever",
    name: "BeadPunks Forever",
    slug: "beadpunks-forever",
    chain: "ethereum",
    chainLabel: "Ethereum",
    status: "upcoming",
    priceLabel: "FREE (Allowlist)",
    stageLabel: "OG · GTD Allowlist",
    limitPerWallet: "1 per wallet",
    supply: "See OpenSea",
    mintWindow: "Minting soon (listed Dec 28, 2026)",
    description: "Upcoming OpenSea drop featuring free OG & GTD allowlist mint stages (1 per wallet).",
    openseaUrl: "https://opensea.io/collection/beadpunks-forever/overview",
    imageUrl: null,
  },
  {
    id: "blockbond",
    name: "BLOCKBOND",
    slug: "blockbond",
    chain: "ethereum",
    chainLabel: "Ethereum",
    status: "upcoming",
    priceLabel: "FREE (WL) · 0.0005 ETH Pub",
    stageLabel: "Whitelist / Public",
    limitPerWallet: "1 per wallet",
    supply: "10,000",
    mintWindow: "WL Jan 1, 2027 16:00 UTC · Pub Jan 2–10",
    description: "100% onchain generative bond artwork drawn at mint; 12 monthly coupons mature the border over 1 year.",
    openseaUrl: "https://opensea.io/collection/blockbond/overview",
    imageUrl: null,
  },
  {
    id: "leadloop-633210154",
    name: "LeadLoop",
    slug: "leadloop-633210154",
    chain: "ink",
    chainLabel: "Ink",
    status: "upcoming",
    priceLabel: "FREE (gas only)",
    stageLabel: "Scheduled Free Drop",
    limitPerWallet: "See OpenSea",
    supply: "2,000",
    mintWindow: "Scheduled drop on Ink Chain",
    description: "2,000 astral jelly frogs launching via a scheduled free mint drop on Ink Chain.",
    openseaUrl: "https://opensea.io/collection/leadloop-633210154/overview",
    imageUrl: null,
  },
];

function isFreePrice(price) {
  if (price == null) return false;
  const s = String(price).trim();
  if (!s) return false;
  if (s === "0" || /^0+(\.0+)?$/.test(s)) return true;
  const n = Number(s);
  return Number.isFinite(n) && n === 0;
}

function niceChain(chain = "") {
  const map = {
    ethereum: "Ethereum",
    base: "Base",
    polygon: "Polygon",
    matic: "Polygon",
    arbitrum: "Arbitrum",
    optimism: "Optimism",
    zora: "Zora",
    bsc: "BNB Chain",
    avalanche: "Avalanche",
    ink: "Ink",
    robinhood: "Robinhood Chain",
    abstract: "Abstract",
    ape_chain: "ApeChain",
    berachain: "Berachain",
    monad: "Monad",
  };
  const key = String(chain).toLowerCase();
  return map[key] || (key ? key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, " ") : "EVM");
}

function fmtTime(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toUTCString().replace("GMT", "UTC").slice(5, 22) + " UTC";
}

function readCachedKey() {
  try {
    if (!fs.existsSync(KEY_FILE)) return null;
    const data = JSON.parse(fs.readFileSync(KEY_FILE, "utf-8"));
    if (data?.key && data?.expiresAt && Date.now() < data.expiresAt) return data.key;
  } catch {}
  return null;
}

function saveCachedKey(key, ttlMs = 6 * 24 * 60 * 60 * 1000) {
  try {
    fs.mkdirSync("./data", { recursive: true });
    fs.writeFileSync(KEY_FILE, JSON.stringify({ key, expiresAt: Date.now() + ttlMs }));
  } catch {}
}

async function getOpenSeaKey(forceNew = false) {
  if (process.env.OPENSEA_API_KEY) return process.env.OPENSEA_API_KEY.trim();
  if (!forceNew) {
    const cached = readCachedKey();
    if (cached) return cached;
  }
  const r = await fetch(`${OS_API}/auth/keys`, {
    method: "POST",
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`OpenSea instant key HTTP ${r.status}`);
  const j = await r.json();
  const key = j?.key || j?.api_key || j?.apiKey;
  if (!key) throw new Error("OpenSea instant key missing in response");
  saveCachedKey(key);
  return key;
}

function normalizeDrop(drop, defaultStatus) {
  const active = drop.active_stage || null;
  const next = drop.next_stage || null;
  const activeFree = active && isFreePrice(active.price);
  const nextFree = next && isFreePrice(next.price);
  if (!activeFree && !nextFree) return null;

  const isLive = Boolean(drop.is_minting && activeFree);
  const stage = isLive ? active : (nextFree ? next : active);
  const start = fmtTime(stage?.start_time);
  const end = fmtTime(stage?.end_time);
  const windowText = isLive
    ? (end ? `Live now · ends ${end}` : "Live now")
    : (start ? `Starts ${start}` : "Upcoming");

  const stageType = stage?.stage_type === "public_sale" ? "Public" : "Allowlist";
  const stageLabel = stage?.label ? `${stage.label} (${stageType})` : stageType;
  const slug = drop.collection_slug || "";
  const url = drop.opensea_url || (slug ? `https://opensea.io/collection/${slug}/overview` : "https://opensea.io/drops");
  const chainKey = String(drop.chain || "ethereum").toLowerCase();

  return {
    id: slug || drop.contract_address || drop.collection_name,
    name: drop.collection_name || slug || "Untitled Drop",
    slug,
    chain: chainKey,
    chainLabel: niceChain(chainKey),
    status: isLive ? "live" : (defaultStatus || "upcoming"),
    priceLabel: "FREE (gas only)",
    stageLabel,
    limitPerWallet: stage?.max_per_wallet ? `${stage.max_per_wallet} per wallet` : "See OpenSea",
    supply: stage?.max_token_supply_for_stage || "See OpenSea",
    mintWindow: windowText,
    description: `${stageLabel} free mint on ${niceChain(chainKey)} via OpenSea${drop.drop_type ? ` (${drop.drop_type})` : ""}. Verify eligibility & gas before minting.`,
    contractAddress: drop.contract_address || null,
    openseaUrl: url,
    imageUrl: drop.image_url || null,
  };
}

async function fetchOpenSeaDrops(key, type) {
  const r = await fetch(`${OS_API}/drops?type=${encodeURIComponent(type)}&limit=100`, {
    headers: { accept: "application/json", "X-API-KEY": key },
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) {
    const err = new Error(`OpenSea drops (${type}) HTTP ${r.status}`);
    err.status = r.status;
    throw err;
  }
  const j = await r.json();
  return Array.isArray(j?.drops) ? j.drops : [];
}

async function loadLiveFromOpenSea() {
  let key = await getOpenSeaKey(false);
  let featured, upcoming;
  try {
    [featured, upcoming] = await Promise.all([
      fetchOpenSeaDrops(key, "featured"),
      fetchOpenSeaDrops(key, "upcoming"),
    ]);
  } catch (err) {
    if (err?.status === 401 && !process.env.OPENSEA_API_KEY) {
      key = await getOpenSeaKey(true);
      [featured, upcoming] = await Promise.all([
        fetchOpenSeaDrops(key, "featured"),
        fetchOpenSeaDrops(key, "upcoming"),
      ]);
    } else {
      throw err;
    }
  }

  const seen = new Set();
  const items = [];
  for (const d of [...featured.map(x => normalizeDrop(x, "live")), ...upcoming.map(x => normalizeDrop(x, "upcoming"))]) {
    if (!d || seen.has(d.id)) continue;
    seen.add(d.id);
    items.push(d);
  }
  return items;
}

export async function getFreeMints({ force = false, status = "all", chain = "all" } = {}) {
  const now = Date.now();
  const canForce = force && (now - lastManualRefreshAt > REFRESH_COOLDOWN_MS);
  if (canForce) lastManualRefreshAt = now;

  if (!memCache || canForce || (now - memCacheAt > CACHE_TTL_MS)) {
    try {
      const liveItems = await loadLiveFromOpenSea();
      if (liveItems.length > 0) {
        memCache = {
          source: "opensea-live",
          sourceLabel: "Live · OpenSea Drops API v2",
          updatedAt: new Date().toISOString(),
          note: "Filtered strictly for active or upcoming free mint stages (price = 0). Always verify eligibility & gas on OpenSea.",
          items: liveItems,
        };
      } else {
        memCache = {
          source: "snapshot",
          sourceLabel: "Verified OpenSea Snapshot (Dec 28, 2026)",
          updatedAt: SNAPSHOT_UPDATED_AT,
          note: "OpenSea API returned no free featured/upcoming drops right now; showing recently verified OpenSea free mints. Check live status before minting.",
          items: VERIFIED_FALLBACK_MINTS,
        };
      }
      memCacheAt = now;
    } catch (err) {
      memCache = {
        source: "snapshot",
        sourceLabel: "Verified OpenSea Snapshot (Dec 28, 2026)",
        updatedAt: SNAPSHOT_UPDATED_AT,
        note: `Showing verified OpenSea free-mint listings (live API unavailable: ${err.message}). Verify live stage status on OpenSea.`,
        items: VERIFIED_FALLBACK_MINTS,
      };
      memCacheAt = now;
    }
  }

  let items = memCache.items;
  if (status && status !== "all") items = items.filter(i => i.status === status);
  if (chain && chain !== "all") items = items.filter(i => i.chain === chain.toLowerCase());

  const live = items.filter(i => i.status === "live");
  const upcoming = items.filter(i => i.status === "upcoming");
  const chains = [...new Set(memCache.items.map(i => i.chain))].sort();

  return {
    ok: true,
    source: memCache.source,
    sourceLabel: memCache.sourceLabel,
    updatedAt: memCache.updatedAt,
    note: memCache.note,
    total: items.length,
    liveCount: memCache.items.filter(i => i.status === "live").length,
    upcomingCount: memCache.items.filter(i => i.status === "upcoming").length,
    chains,
    live,
    upcoming,
    items,
  };
}

export function formatFreeMintsText(data, limit = 8) {
  const esc = (s) => String(s || "").replace(/[_*[\]`]/g, "");
  const fmt = (m) =>
    `• ${esc(m.name)} (${esc(m.chainLabel)})\n` +
    `  ${esc(m.priceLabel)} · ${esc(m.limitPerWallet)} · Supply: ${esc(m.supply)}\n` +
    `  ${esc(m.mintWindow)}\n` +
    `  ${m.openseaUrl}`;

  const live = data.live.slice(0, Math.ceil(limit / 2));
  const upcoming = data.upcoming.slice(0, Math.floor(limit / 2));
  const parts = [
    `OpenSea Free Mints`,
    `Source: ${esc(data.sourceLabel)}`,
    ``,
    `LIVE (${data.liveCount})`,
    ...(live.length ? live.map(fmt) : ["• None right now"]),
    ``,
    `UPCOMING (${data.upcomingCount})`,
    ...(upcoming.length ? upcoming.map(fmt) : ["• None right now"]),
    ``,
    `Always check stage eligibility & gas fees before minting.`,
  ];
  return parts.join("\n");
}

// ── Mint link analyzer (for /mint & auto-detect) ───────────────────────────
const MINT_HOSTS = [
  { re: /(?:^|\.)opensea\.io$/i,     platform: "OpenSea",     chainHint: "EVM / Multichain" },
  { re: /(?:^|\.)mint\.fun$/i,       platform: "mint.fun",    chainHint: "Ethereum / Base / Zora / OP" },
  { re: /(?:^|\.)magiceden\.io$/i,   platform: "Magic Eden",  chainHint: "Multichain / Solana / EVM" },
  { re: /(?:^|\.)zora\.co$/i,        platform: "Zora",        chainHint: "Zora / Base / Ethereum" },
  { re: /(?:^|\.)highlight\.xyz$/i,  platform: "Highlight",   chainHint: "Base / Ethereum / Arbitrum" },
  { re: /(?:^|\.)manifold\.xyz$/i,   platform: "Manifold",    chainHint: "Ethereum / Base / OP" },
  { re: /(?:^|\.)launchmynft\.io$/i, platform: "LaunchMyNFT", chainHint: "Solana / EVM" },
];

export function extractMintUrl(text = "") {
  const m = String(text).match(/https?:\/\/[^\s<>()]+/i);
  if (!m) return null;
  try {
    const u = new URL(m[0]);
    if (MINT_HOSTS.some(h => h.re.test(u.hostname))) return u.toString();
  } catch {}
  return null;
}

export function analyzeMintUrl(rawUrl, wallet = null) {
  let u;
  try { u = new URL(rawUrl); } catch { return null; }
  const hostInfo = MINT_HOSTS.find(h => h.re.test(u.hostname)) || {
    platform: u.hostname,
    chainHint: "Unknown",
  };
  const contractMatch = u.pathname.match(/0x[a-fA-F0-9]{40}/);
  const slugMatch = u.pathname.match(/\/(?:collection|drops)\/([^/?#]+)/i);
  const slug = slugMatch?.[1] || null;
  const contract = contractMatch?.[0] || null;

  const lines = [
    `Mint Link Detected`,
    `Platform: ${hostInfo.platform}`,
    `Chain hint: ${hostInfo.chainHint}`,
    slug ? `Collection: ${slug}` : null,
    contract ? `Contract: ${contract}` : null,
    wallet ? `Wallet: ${wallet}` : null,
    `Link: ${u.toString()}`,
    ``,
    `Tips: Verify contract, official socials, mint price, and gas before signing.`,
  ].filter(v => v !== null);

  return {
    platform: hostInfo.platform,
    chainHint: hostInfo.chainHint,
    slug,
    contract,
    url: u.toString(),
    text: lines.join("\n"),
  };
}
