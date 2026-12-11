# Paragon Ink uptime monitor

Checks https://paragon-demo-live.fly.dev/healthz from GitHub (outside the app's hosting) every 10 minutes.

- Each run: GET /healthz with a 20-second timeout. If it fails, it retries twice, one minute apart. The run counts as failed only if all 3 attempts fail.
- After 2 failed runs in a row, it sends one text: "Paragon Ink is down since <time ET>".
- When the site answers again, it sends one text: "Paragon Ink is back up".
- No repeated texts in between.
- Texts go through the shop's Twilio messaging service to the owner's cell.
- State is kept in state.json on the monitor-state branch.

To pause it: open the Actions tab, choose "Paragon Ink uptime monitor", open the "..." menu, and pick Disable workflow.

No credentials are stored in this repo. They live only in GitHub Actions secrets:
TWILIO_ACCOUNT_SID, TWILIO_API_KEY, TWILIO_API_SECRET, TWILIO_MESSAGING_SERVICE_SID, ALERT_TO.
