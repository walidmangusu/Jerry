# Jerry Bot v4

Telegram Web3 contract-interactor bot for the TMM community: dashboard, wallet import (private key / seed phrase), tasks, wallet tracking (Etherscan family), group wallet collector, access gate (trial / code / ETH payment), optional AI Q&A.

## Quick start
```bash
cp .env.example .env          # fill TELEGRAM_BOT_TOKEN, VAULT_SECRET (openssl rand -hex 32), ADMIN_IDS, PAYMENT_WALLET_ADDRESS
npm ci
npm run check                 # syntax lint + tests
npm start
```
Create the bot with @BotFather → `/newbot`. Get your numeric ID from @userinfobot (put it in `ADMIN_IDS`).

## Commands
| Command | Who | What |
|---|---|---|
| `/start` | all | Dashboard (needs access) |
| `/trial` `/redeem CODE` `/pay` `/verify 0xHASH` `/plans` | all | Get access |
| `/gencode [plan]` | admin | Make a redeem code |
| `/track` `/untrack` `/trackers` `/txns` `/walletinfo` | users | Wallet tracking |
| `/collect` `/submit` `/submissions` `/stopcollect` | groups | Wallet collection |
| `/ask question` | users | AI answer (injection-guarded, token-budgeted) |
| `/privacy` `/terms` `/mydata` `/deletedata CONFIRM` | all | Legal + data rights |
| `/stats` | admin | Anonymous usage counts |

## Safety model (read this)
* **Wallet keys** are AES-256-GCM encrypted with a per-user key derived from `VAULT_SECRET`. Lose/change the secret ⇒ imported wallets become unreadable. Back it up separately from `data/`. (v3's hardcoded PIN is gone; v3 wallets must be re-imported.)
* Messages containing a private key / seed phrase are deleted from the chat right after import (best effort; bots can only delete in DMs for messages < 48h).
* **`LIVE_TX_ENABLED=false` by default**: the *Fire* button is a clearly-labelled dry run. Set `true` only after testing on a testnet/staging bot. Live broadcasting has **not** been tested end-to-end in this repo.
* Spend caps: `MAX_TX_VALUE_ETH`, `MAX_DAILY_SPEND_ETH` (per user).
* Payment txHashes are single-use; verification checks recipient, amount, and success on-chain.

## Operations
| Concern | Where |
|---|---|
| Tests | `npm test` (node:test; 23 tests: vault, access/payments, limits, backup/restore, erase, RPC fallback, health, analytics, AI guard eval set) |
| CI | `.github/workflows/ci.yml` — lint, tests on Node 20/22, secret scan, `npm audit`; deploy jobs are **stubs** until you add SSH secrets |
| Staging | separate bot token + `.env.staging` (`cp .env.staging.example .env.staging`); `ENV=staging ./scripts/deploy.sh deploy` or `docker compose --profile staging up -d` |
| Deploy / rollback | `./scripts/deploy.sh deploy` (backs up data, smoke-tests, auto-rolls back) · `./scripts/deploy.sh rollback` · Docker: `TAG=<old> docker compose --profile production up -d` |
| Backups | auto every 6h to `./backups` (keep 14) · `npm run backup` · `node ops/backup.js list` · `node ops/backup.js restore <folder>` · **copy `backups/` off-box** (S3/rsync) |
| Error tracking | `data/errors.log` + `ERROR_WEBHOOK_URL` + DM alert to admins; secrets are redacted |
| Uptime / perf | `GET :8080/health`, `/ready`, `/metrics` (Bearer `HEALTH_TOKEN`). Point UptimeRobot/BetterStack at `/health` |
| Analytics | anonymous, first-party (`/stats`); no wallet or message content |
| API fallback | `ops/rpc.js` (RPC lists in env), AI model fallback list `AI_MODELS`, canned reply when all fail |
| Smoke test | `npm run smoke` (after start) |

## Known gaps
* Telegram has no cookies/SEO/Open Graph/accessibility surface — those apply to the web app (see `jerry-backend`).
* The ethers `JsonRpcProvider` calls in `txEngine.js` still use the first RPC of each chain; `ops/rpc.js` fallback is used for raw JSON-RPC only.
* SPF/DKIM/DMARC and custom domain/SSL apply to the backend/website — see `jerry-backend/README.md`.
* Live tx path, Telegram message deletion and real Etherscan verification need a run with real keys; they are unit-tested only with mocks.
