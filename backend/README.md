# Jerry Backend v2 (auth API + website)

Express + SQLite. Serves the animated login/sign-up site and the auth API.

```bash
cp .env.example .env     # fill JWT_SECRET, ADMIN_MASTER_SECRET, SMTP_*, FRONTEND_URL
npm ci && npm run lint && npm test
npm start                # http://localhost:3001
npm run smoke            # (server running) boots checks: health, headers, 401s
```

## API
| Route | Auth | Notes |
|---|---|---|
| `POST /api/auth/register` | – | Sends hashed-at-rest 6-digit OTP (10 min, 5 attempts). Admin key (8 digits) returned **once**, stored only as bcrypt hash |
| `POST /api/auth/verify-otp` · `resend-otp` | – | Rate limited (10 / 5 per window) |
| `POST /api/auth/login` | – | Admin role also needs the admin key |
| `GET /api/auth/me` | Bearer | |
| `POST /api/auth/refresh` | Bearer | Rotates token; old one revoked |
| `POST /api/auth/logout` | Bearer | Revokes token (jti list) |
| `GET /api/auth/export` | Bearer | Download your data |
| `DELETE /api/auth/account` | Bearer + password | Permanent deletion |
| `GET /api/health` | – | Includes DB check (for uptime monitors) |

Tokens: HS256, 1h default, `jti` revocation, secret must be 32+ random chars (server refuses to start otherwise). Production refuses to start without an exact `FRONTEND_URL` (no `*`).

## Go-live checklist (things code cannot do for you)
1. **Domain + SSL** — point DNS A/AAAA to your server, then `caddy run` with the included `Caddyfile` (automatic Let's Encrypt, HTTP→HTTPS). Replace every `YOUR-DOMAIN.com` in `public/` (canonical, og:url, og:image, sitemap, robots).
2. **Email authentication (SPF / DKIM / DMARC)** — use an email provider on your domain (Resend, Postmark, SES, Google Workspace). Add the DNS records it gives you:
   * SPF: `TXT @  "v=spf1 include:<provider> ~all"` (one SPF record only)
   * DKIM: the `TXT <selector>._domainkey` record from the provider
   * DMARC: `TXT _dmarc  "v=DMARC1; p=none; rua=mailto:you@YOUR-DOMAIN.com"` → move to `p=quarantine` after reports look clean
   Verify at mail-tester.com / the provider dashboard. Set `EMAIL_FROM` to an address on that domain.
3. **Staging** — run a second copy with `NODE_ENV=development`, its own `.env`, DB and subdomain (`staging.YOUR-DOMAIN.com`); promote only after `npm run smoke` passes.
4. **Backups** — `npm run backup` (consistent SQLite snapshot, keeps 14); cron it: `0 */6 * * * cd /app && npm run backup`. Restore: stop server → `node scripts/backup-db.js restore backups/<file>` (integrity-checked). Copy `backups/` off the server.
5. **Rollback** — keep the previous release folder; switch the symlink/`pm2` target back and restart. DB schema changes here are additive only.
6. **Monitoring** — point an uptime monitor at `https://YOUR-DOMAIN.com/api/health`; set `ERROR_WEBHOOK_URL` for 500 alerts.
7. Add a real contact email to `public/privacy.html`; have a lawyer review the legal pages.

## Verified vs. not verified
Verified in the build environment: JS syntax, unit tests (OTP hashing, secrets), static-markup tests (SEO/OG/a11y/legal), and a headless-browser check of the page at desktop/phone/tablet widths (no horizontal scroll, no JS errors, skip-link is first Tab stop, 1.1 s load under 400 ms/request latency).
**Not verified (packages could not be installed here):** the Express server itself, SQLite queries, the new routes (`/refresh`, `/logout`, `/export`, `DELETE /account`), email sending. Run `npm ci && npm test && npm start && npm run smoke` before trusting them.
