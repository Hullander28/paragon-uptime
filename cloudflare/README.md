# Paragon Ink uptime monitor: Cloudflare Worker

This is the main scheduler for the monitor. GitHub's own schedule never fired for this repo, so the 10-minute checks run here instead. The GitHub workflow in this repo is now manual-only (workflow_dispatch) and is a backup.

- Worker: paragon-uptime, cron */10 * * * * (every 10 minutes, UTC clock)
- Each run: GET https://paragon-demo-live.fly.dev/healthz, up to 3 tries, 20-second timeout, about 20 seconds apart. The run fails only if all 3 fail.
- After 2 failed runs in a row it sends one text: "Paragon Ink is down since <time ET>".
- When the site answers again it sends one text: "Paragon Ink is back up". Nothing in between. If a text can't be sent, it is retried on the next run.
- State is stored in the KV namespace paragon-uptime-state (binding STATE, key "state").
- GET /status returns only {status, last_checked, consecutive_failures}.

## Secrets (set with wrangler secret put, never in this repo)
TWILIO_ACCOUNT_SID, TWILIO_API_KEY, TWILIO_API_SECRET, TWILIO_MESSAGING_SERVICE_SID, ALERT_TO

## Deploy
    cd cloudflare
    npx wrangler@latest deploy
    printf %s "<value>" | npx wrangler@latest secret put TWILIO_API_KEY    # repeat for each secret

## Test the logic offline (no network, no texts)
    node test.mjs

## Pause it
Cloudflare dashboard > Workers & Pages > paragon-uptime > Settings > Triggers > Cron Triggers > delete the cron (or run: npx wrangler@latest triggers deploy after removing the crons line). To stop it for good: npx wrangler@latest delete paragon-uptime.

## Cost
Free plan: 144 runs a day, well under the 100,000 requests/day limit. Waiting on the site doesn't count as CPU time. KV use is 144 reads and 144 writes a day, under the free limits (100,000 reads, 1,000 writes). Each outage costs about 2 texts (roughly 3 cents).
