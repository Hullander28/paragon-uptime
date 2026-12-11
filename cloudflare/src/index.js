// Paragon Ink outside uptime monitor (Cloudflare Worker, cron every 10 minutes).
// Same behavior as the GitHub monitor: 3 tries per run (20 s timeout, ~20 s apart); text only after
// 2 failed runs in a row; one "back up" text on recovery; nothing in between; unsent texts retry next run.
// Secrets (Worker secrets, never in code): TWILIO_ACCOUNT_SID, TWILIO_API_KEY, TWILIO_API_SECRET,
// TWILIO_MESSAGING_SERVICE_SID, ALERT_TO. State lives in KV key "state".

const HEALTH_URL = "https://paragon-demo-live.fly.dev/healthz";
const TIMEOUT_MS = 20000;
const TRIES = 3;
const GAP_MS = 20000;
const FAILS_BEFORE_ALERT = 2;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function fmtET(iso) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true,
  }).formatToParts(new Date(iso));
  const g = (t) => parts.find((p) => p.type === t).value;
  return g("month") + " " + g("day") + ", " + g("year") + " " + g("hour") + ":" + g("minute") + " " + g("dayPeriod") + " ET";
}

async function probe(fetchFn) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchFn(HEALTH_URL, { signal: ctl.signal, headers: { "cache-control": "no-cache", "user-agent": "paragon-uptime-worker" } });
    if (res.status !== 200) return [false, "HTTP " + res.status];
    let ok = false;
    try { ok = (await res.json()).ok === true; } catch (e) { ok = false; }
    return ok ? [true, "HTTP 200 ok"] : [false, "HTTP 200 but unexpected body"];
  } catch (e) {
    return [false, e && e.name === "AbortError" ? "timeout" : "network error"];
  } finally {
    clearTimeout(timer);
  }
}

export async function check(fetchFn, sleepFn) {
  const results = [];
  for (let i = 0; i < TRIES; i++) {
    if (i) await sleepFn(GAP_MS);
    const [ok, why] = await probe(fetchFn);
    results.push(why);
    if (ok) return [true, results];
  }
  return [false, results];
}

async function sendSms(env, body, fetchFn) {
  const auth = btoa(env.TWILIO_API_KEY + ":" + env.TWILIO_API_SECRET);
  const form = new URLSearchParams({ To: env.ALERT_TO, Body: body, MessagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID });
  try {
    const res = await fetchFn("https://api.twilio.com/2010-04-01/Accounts/" + env.TWILIO_ACCOUNT_SID + "/Messages.json", {
      method: "POST", headers: { Authorization: "Basic " + auth, "content-type": "application/x-www-form-urlencoded" }, body: form,
    });
    return res.status >= 200 && res.status < 300;
  } catch (e) {
    return false;
  }
}

async function loadState(env) {
  let s = null;
  try { s = await env.STATE.get("state", "json"); } catch (e) { s = null; }
  s = s && typeof s === "object" ? s : {};
  return Object.assign({ status: "up", consecutive_failures: 0, first_failure_at: null, down_since: null, last_checked: null, last_result: null }, s);
}

export async function run(env, fetchFn = fetch, sleepFn = sleep, now = () => new Date()) {
  const s = await loadState(env);
  const started = now().toISOString();
  const [ok, results] = await check(fetchFn, sleepFn);
  s.last_checked = started;
  s.last_result = ok ? "up" : "down (" + results.join("; ") + ")";
  if (ok) {
    s.consecutive_failures = 0;
    s.first_failure_at = null;
    if (s.status === "down") {
      if (await sendSms(env, "Paragon Ink is back up", fetchFn)) { s.status = "up"; s.down_since = null; }
    }
  } else {
    s.consecutive_failures += 1;
    if (!s.first_failure_at) s.first_failure_at = started;
    if (s.status !== "down" && s.consecutive_failures >= FAILS_BEFORE_ALERT) {
      if (await sendSms(env, "Paragon Ink is down since " + fmtET(s.first_failure_at), fetchFn)) { s.status = "down"; s.down_since = s.first_failure_at; }
    }
  }
  await env.STATE.put("state", JSON.stringify(s));
  return s;
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(run(env));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/status") {
      const s = await loadState(env);
      return new Response(JSON.stringify({ status: s.status, last_checked: s.last_checked, consecutive_failures: s.consecutive_failures }), {
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      });
    }
    return new Response("Not found", { status: 404 });
  },
};
