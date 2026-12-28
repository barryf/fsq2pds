# train-board

Full-screen "is my next train on time?" page for the car browser. A Cloudflare Worker, separate from fsq2pds, using National Rail's live departures.

| Screen | Meaning |
|--------|---------|
| Green | On time |
| Amber | Late (with minutes), or delayed with no estimate |
| Red | Cancelled (shows the next one running) |
| Grey | No trains, or no trustworthy live data |

It refreshes every 30 seconds and when the browser wakes. Data older than 2.5 minutes is dropped, not shown as current.

## Setup

1. Register free at [raildata.org.uk](https://raildata.org.uk) and subscribe to **Live Departure Board**.
2. On its Specification tab, copy the **Consumer key** (not the secret). Check the endpoint matches `LDBWS_URL` in `wrangler.toml`.
3. In this directory:

```sh
npm install
npx wrangler deploy
npx wrangler secret put LDBWS_API_KEY
```

Change `FROM` / `TO` in `wrangler.toml` for other stations. For local dev, put `LDBWS_API_KEY=...` in `.dev.vars` and run `npm run dev`.
