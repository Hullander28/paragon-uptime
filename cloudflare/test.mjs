import { run, fmtET } from "./src/index.js";
const kv = { d: {}, async get(k, t) { return this.d[k] ? JSON.parse(this.d[k]) : null; }, async put(k, v) { this.d[k] = v; } };
const env = { STATE: kv, TWILIO_ACCOUNT_SID: "ACx", TWILIO_API_KEY: "SKx", TWILIO_API_SECRET: "s", TWILIO_MESSAGING_SERVICE_SID: "MGx", ALERT_TO: "+10000000000" };
let healthy = true, sent = [], healthCalls = 0, smsOK = true;
const f = async (url, opts) => {
  if (url.includes("twilio")) { if (!smsOK) return { status: 500 }; sent.push(new URLSearchParams(opts.body).get("Body")); return { status: 201 }; }
  healthCalls++; if (!healthy) throw new Error("down");
  return { status: 200, json: async () => ({ ok: true }) };
};
const nosleep = async () => {};
let t = Date.parse("2026-12-11T03:00:00Z"); const now = () => new Date((t += 600000));
const step = async (label) => { const s = await run(env, f, nosleep, now); console.log(label.padEnd(34), s.status, s.consecutive_failures, "sent:", JSON.stringify(sent)); };
await step("up"); healthy = false; healthCalls = 0;
await step("fail run 1 (no text)"); console.log("tries in a failed run:", healthCalls);
healthy = true; await step("recovers before alert");
healthy = false; await step("fail 1"); smsOK = false; await step("fail 2, sms fails -> retry");
smsOK = true; await step("fail 3, sms ok -> down text");
await step("fail 4 no repeat"); await step("fail 5 no repeat");
healthy = true; smsOK = false; await step("up, back-up sms fails (stay down)");
smsOK = true; await step("up, back-up text sent"); await step("up, nothing more");
console.log(fmtET("2026-12-11T03:08:00Z"), "|", fmtET("2026-07-04T16:05:00Z"));
