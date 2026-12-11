#!/usr/bin/env python3
"""Outside uptime monitor for Paragon Ink.

Checks https://paragon-demo-live.fly.dev/healthz. A run fails only if the first
attempt and 2 retries (a minute apart) all fail. After 2 consecutive failed runs
it texts the owner once ("Paragon Ink is down since <time ET>"), then texts once
more when the site recovers ("Paragon Ink is back up"). No repeats in between.

State lives in state.json, which the workflow keeps on the 'monitor-state' branch.
Standard library only.
"""
import base64
import datetime as dt
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

HEALTH_URL = os.environ.get("HEALTH_URL", "https://paragon-demo-live.fly.dev/healthz")
STATE_FILE = os.environ.get("STATE_FILE", "state.json")
TIMEOUT = 20
RETRIES = 2
RETRY_WAIT = 60
FAILS_BEFORE_ALERT = 2
ET = ZoneInfo("America/New_York")
TEST_BODY = "Paragon Ink monitor test: if you got this, outage texts work."


def now_utc():
    return dt.datetime.now(dt.timezone.utc)


def fmt_et(iso):
    t = dt.datetime.fromisoformat(iso).astimezone(ET)
    return t.strftime("%b ") + str(t.day) + t.strftime(", %Y ") + t.strftime("%I:%M %p").lstrip("0") + " ET"


def probe():
    req = urllib.request.Request(HEALTH_URL, headers={"User-Agent": "paragon-uptime-monitor", "Cache-Control": "no-cache"})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            body = r.read(2000).decode("utf-8", "replace")
            if r.status != 200:
                return False, f"HTTP {r.status}"
            try:
                ok = json.loads(body).get("ok") is True
            except ValueError:
                ok = False
            return (True, "HTTP 200 ok") if ok else (False, "HTTP 200 but unexpected body")
    except urllib.error.HTTPError as e:
        return False, f"HTTP {e.code}"
    except Exception as e:  # timeout, DNS, refused, TLS
        return False, type(e).__name__


def check(sleep=time.sleep):
    results = []
    for attempt in range(1 + RETRIES):
        if attempt:
            sleep(RETRY_WAIT)
        ok, why = probe()
        results.append(why)
        print(f"attempt {attempt + 1}: {why}")
        if ok:
            return True, results
    return False, results


def load_state():
    try:
        with open(STATE_FILE) as f:
            s = json.load(f)
    except (FileNotFoundError, ValueError):
        s = {}
    if not isinstance(s, dict):
        s = {}
    s.setdefault("status", "up")
    s.setdefault("consecutive_failures", 0)
    s.setdefault("first_failure_at", None)
    s.setdefault("down_since", None)
    s.setdefault("last_checked", None)
    s.setdefault("last_result", None)
    return s


def save_state(s):
    with open(STATE_FILE, "w") as f:
        json.dump(s, f, indent=2, sort_keys=True)
        f.write("\n")


def send_sms(body):
    ac = os.environ["TWILIO_ACCOUNT_SID"]
    key = os.environ["TWILIO_API_KEY"]
    secret = os.environ["TWILIO_API_SECRET"]
    data = {"To": os.environ["ALERT_TO"], "Body": body}
    if os.environ.get("TWILIO_MESSAGING_SERVICE_SID"):
        data["MessagingServiceSid"] = os.environ["TWILIO_MESSAGING_SERVICE_SID"]
    else:
        data["From"] = os.environ["TWILIO_FROM"]
    req = urllib.request.Request(
        f"https://api.twilio.com/2010-04-01/Accounts/{ac}/Messages.json",
        data=urllib.parse.urlencode(data).encode(),
        headers={"Authorization": "Basic " + base64.b64encode(f"{key}:{secret}".encode()).decode()},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            m = json.loads(r.read())
            print(f"text queued: sid {m.get('sid')} status {m.get('status')}")
            return True
    except urllib.error.HTTPError as e:
        try:
            err = json.loads(e.read())
            print(f"text FAILED: HTTP {e.code} Twilio code {err.get('code')}")
        except Exception:
            print(f"text FAILED: HTTP {e.code}")
        return False
    except Exception as e:
        print(f"text FAILED: {type(e).__name__}")
        return False


def run(send=send_sms, sleep=time.sleep):
    s = load_state()
    started = now_utc().isoformat(timespec="seconds")
    ok, results = check(sleep)
    s["last_checked"] = started
    s["last_result"] = "up" if ok else "down (" + "; ".join(results) + ")"

    if ok:
        s["consecutive_failures"] = 0
        s["first_failure_at"] = None
        if s["status"] == "down":
            if send("Paragon Ink is back up"):
                s["status"] = "up"
                s["down_since"] = None
            else:
                print("recovery text not sent; will retry next run")
    else:
        s["consecutive_failures"] += 1
        if not s["first_failure_at"]:
            s["first_failure_at"] = started
        if s["status"] != "down" and s["consecutive_failures"] >= FAILS_BEFORE_ALERT:
            since = fmt_et(s["first_failure_at"])
            if send(f"Paragon Ink is down since {since}"):
                s["status"] = "down"
                s["down_since"] = s["first_failure_at"]
            else:
                print("down text not sent; will retry next run")
    save_state(s)
    print(f"result: {'UP' if ok else 'DOWN'}; state: {s['status']}; consecutive failed runs: {s['consecutive_failures']}")
    return 0


if __name__ == "__main__":
    if "--test-text" in sys.argv:
        sys.exit(0 if send_sms(TEST_BODY) else 1)
    sys.exit(run())
