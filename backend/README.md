# Orbital Orchard backend — accounts + public scoreboard

A single Cloudflare Worker (`worker.js`) backed by a Cloudflare D1 database
(`schema.sql`). It provides optional accounts (username + password, no
email), cloud progress snapshots, and opt-in public scoreboards for
Daily / Festival / Endless / Boss Rush.

The game works fully without this backend — clear `window.ORBITAL_ORCHARD_SYNC_ENDPOINT` in
`index.html` and boards become "on this device" only.

## Deploy your own (free tier)

Runs on the Cloudflare Workers Free + D1 Free plans. Exceeding free limits
returns errors until the daily reset; it does not charge you.

```sh
npm install -g wrangler
wrangler login

# 1. Create the database
wrangler d1 create orbital-orchard
#    → copy the database_id it prints into wrangler.toml (below)

# 2. Apply the schema
wrangler d1 execute orbital-orchard --remote --file=schema.sql

# 3. Configure wrangler.toml next to worker.js:
#      name = "orbital-orchard-api"
#      main = "worker.js"
#      compatibility_date = "2026-12-30"
#      [[d1_databases]]
#      binding = "DB"
#      database_name = "orbital-orchard"
#      database_id = "<id from step 1>"

# 4. Deploy
wrangler deploy
#    → prints your https://orbital-orchard-api.<your-subdomain>.workers.dev URL
```

Then set `window.ORBITAL_ORCHARD_SYNC_ENDPOINT` near the top of `../index.html` to that URL.
No API keys or secrets belong in the game file — the Worker URL is public.

## API

| Endpoint | Purpose |
| --- | --- |
| `GET /health` | Liveness check |
| `POST /auth/register` | Create account → session token |
| `POST /auth/login` | Sign in → session token |
| `GET /me` | Current account |
| `PATCH /me` | Update display name / scoreboard opt-in |
| `DELETE /me` | Delete account, scores, sessions, snapshot |
| `PUT /me/snapshot` | Save progress snapshot (512 KB cap) |
| `POST /scores` | Post a score (opt-in + Classic fairness enforced) |
| `GET /boards/{board}?period=` | Public board (display name + score only) |

## Security notes

- Passwords: PBKDF2-HMAC-SHA-256, per-account salt, never stored or logged
  in plaintext.
- Session tokens: 32 random bytes, SHA-256 hashed at rest, 90-day expiry,
  revoked on account delete. Sign-out is client-side.
- Ownership: a token can only write its own snapshot and scores.
- Score sanity caps per board; fairness flags (assists/Practice/preview)
  rejected server-side; one best score per account + board + period.
- Rate limits on register/login/scores/snapshot; display-name filter.
- Scores are honor-system: browser-submitted, capped and gated, not
  independently verified.

## CORS

The Worker currently allows any origin (`*`) with bearer tokens and no
cookies, because the demo's permanent home isn't fixed yet. Once the game
has a permanent URL, tighten `Access-Control-Allow-Origin` in `worker.js`
to that origin.
