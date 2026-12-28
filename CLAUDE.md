# fsq2pds

Syncs Foursquare/Swarm checkins to an ATProto PDS (bsky.social) as `com.barryfrost.checkin` records. Runs as a Cloudflare Worker (`scheduled` handler, Cron Trigger every 5 min) with state in D1. Migrated from Val Town (shut down) and off Deno (being wound down after its team joined Cloudflare). The one-time `bootstrap/` scripts run locally on Node 22.18+, which executes `.ts` directly.

## File layout

| File | Purpose |
|------|---------|
| `worker.ts` | Worker entry point; `scheduled()` calls `run(env)` |
| `lib/run.ts` | The sync loop (dedup against `seen_checkins`, subrequest budget) |
| `lib/db.ts` | D1 helpers (state, dedup). Schema is in `migrations/` |
| `lib/foursquare.ts` | Foursquare v2 API client |
| `lib/atproto.ts` | Bluesky XRPC client (createSession, uploadBlob, createRecord, getRecord); takes config, never reads env |
| `lib/photos.ts` | Downloads FSQ photos, enforces 1MB size cap |
| `bootstrap/fsq-oauth.ts` | One-time local script to mint an FSQ OAuth token |
| `bootstrap/backfill.ts` | One-time script to backfill historical checkins |
| `bootstrap/backfill-shouts.ts` | One-time script to backfill `comment` onto already-synced records |
| `migrations/0001_init.sql` | D1 schema (`seen_checkins`, `sync_state`) |
| `test/run.test.ts` | `npm test`: end-to-end tests of `run()` against node:sqlite shaped like D1 and a stubbed fetch |
| `scripts/valtown-export.ts` | Bearer-token-protected Val Town HTTP file that dumped the val's SQLite state as SQL for the D1 import. Used once in the 2026-11-17 migration (see README); kept for reference |
| `wrangler.toml` | Worker config: cron, D1 binding, vars, observability |
| `train-board/` | Unrelated, self-contained Worker (own config, deps, README): live train status page for the car browser |

`lib/` must stay runtime-neutral (plain `fetch`, no `node:*` imports, no env reads). The Worker passes `env` in, and the Node bootstrap scripts pass `process.env` values in. Because Node strips types rather than compiling, `lib/` and `bootstrap/` must use erasable TypeScript only (no enums, namespaces or parameter properties) and `import { type X }` for type-only imports. `erasableSyntaxOnly` and `verbatimModuleSyntax` in both tsconfigs enforce this. `lib/db.ts` and `lib/run.ts` are Worker-only (D1 types).

## Required env vars (Worker secrets via `wrangler secret put`; plain vars in `wrangler.toml`)

| Var | Purpose |
|-----|---------|
| `FSQ_OAUTH_TOKEN` | Long-lived Foursquare user token (doesn't expire) |
| `FSQ_API_VERSION` | FSQ API date-version param (e.g. `20240101`); a `[vars]` entry |
| `BSKY_HANDLE` | Bluesky handle (e.g. `barryfrost.com`) |
| `BSKY_APP_PASSWORD` | Bluesky app password from bsky.app/settings/app-passwords |
| `BSKY_PDS_URL` | PDS base URL (optional `[vars]` entry; defaults to `https://bsky.social`) |

The bootstrap scripts read the same names from their shell environment.

## Key design decisions

- **Idempotency**: `seen_checkins` table with PRIMARY KEY on `fsq_id`. `INSERT OR IGNORE` means re-running is always safe. Before creating a record the cron calls `getRecord`; if the rkey already exists on the PDS it is adopted into D1, so the loop never gets stuck on an rkey conflict.
- **Subrequest budget**: free Workers allow 50 outbound fetches per invocation. `run()` budgets 45 (FSQ + session + 2 per checkin + 2 per photo) and defers the rest to the next run.
- **What gets synced**: every checkin in FSQ's latest page (50, newest by checkin date) that is dated after `launched_at` and not already in `seen_checkins` (one batched `IN (…)` query), oldest first. There is deliberately no "newer than the last synced" cursor filter: Swarm lets you add a missed checkin later with an earlier date, and it must still sync. Limit: a checkin backdated beyond the latest 50 needs `npm run backfill`.
- **Failures**: a failing checkin is logged and skipped; it stays unseen and is retried next run, and doesn't block later ones.
- **`cursor_ts`**: informational only (newest checkin date synced so far); never moves backwards, not used for filtering.
- **First run**: if `launched_at` is unset, sets it (and `cursor_ts`) to NOW and exits. Nothing dated before `launched_at` is ever synced by the cron (prevents accidental historical import).
- **rkey**: Uses FSQ checkin ID directly (hex string, valid AT Proto rkey chars, guaranteed unique).
- **Photos**: Downloaded at FSQ's `1024x1024` size variant. Skipped silently if fetch fails or bytes > 1MB. Checkin record still created.
- **Session**: `getSession(config)` creates a fresh session each call (no cache); called once per cron run. No refresh token logic.
- **Edits/deletes**: Not synced. Records are write-once. Manually delete PDS records if needed. One exception: `bootstrap/backfill-shouts.ts` is a one-time script that patches the `comment` field onto existing records via `putRecord` (with `swapRecord` CAS) when a shout was added to Foursquare after the record was first synced.
- **Backfill**: None for new checkins. Only checkins after first-run timestamp are synced going forward. `bootstrap/backfill.ts` and `bootstrap/backfill-shouts.ts` are one-time scripts for historical data.

## Lexicon

Record collection: `com.barryfrost.checkin`  
Location embedded via `community.lexicon.location.fsq` (struct, not a separate record).  
Record shape: `{ createdAt, location, address?, category?, comment?, photos? }`  
The lexicon doc itself is canonical in the `barryfrost-v7` repo (published there via `npm run publish:lexicon`) — no local copy lives in this repo.

## Tasks

| npm script | Purpose |
|------|---------|
| `npm run dev` | `wrangler dev --test-scheduled`; trigger with `curl localhost:8787/__scheduled` |
| `npm run deploy` | Deploy the Worker |
| `npm test` | Run `test/*.test.ts` with `node --test` |
| `npm run typecheck` | `tsc` over `worker.ts` + `lib/` (Workers types), then `bootstrap/` (Node types, `bootstrap/tsconfig.json`) |
| `npm run db:migrate` | Apply D1 migrations to the remote DB |
| `npm run tail` | Stream live Worker logs |

## Local scripts (one-time, Node 22.18+)

| Task | Purpose |
|------|---------|
| `npm run bootstrap` | Mint an FSQ OAuth token (one-time, local, interactive) |
| `npm run backfill` | Import all historical checkins not yet in the PDS |
| `npm run backfill-shouts` | One-time: add `comment` to already-synced records whose FSQ checkin has a shout that predates this feature. Supports `-- --dry-run` (as does `backfill`). |

## Observability

- Workers Logs (`[observability]` enabled) / `npm run tail` show per-checkin outcome: `Synced <fsq_id> (<venue>) → at://...`
- D1 `seen_checkins` is the audit trail; inspect via the Cloudflare dashboard or `wrangler d1 execute fsq2pds --remote --command "…"`.
- `sync_state` holds `launched_at` (the sync cut-off) and `cursor_ts` (newest synced checkin date, for monitoring).
