import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { flutterwaveConfig } from "../src/payments/flutterwave.ts";
import { lab, sleep, until } from "./harness.ts";

/** Answers like Flutterwave's v3 API, using the response shapes in its own published library. */
async function fakeFlutterwave() {
  const txs = new Map<string, any>(), refunds: { id: string; amount: number; comments: string }[] = [], asked: any[] = []; let down = false, loseNext = false;
  const s = createServer(async (req, res) => {
    let raw = ""; for await (const c of req) raw += c;
    const url = new URL(req.url!, "http://x"), body = raw ? JSON.parse(raw) : {}, send = (code: number, d: object) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(d));
    if (down) return send(503, { status: "error", message: "down" });
    if (req.headers.authorization !== "Bearer FLWSECK_TEST-x") return send(401, { status: "error", message: "Invalid authorization key" });
    if (req.method === "POST" && url.pathname === "/payments") { asked.push(body); return send(200, { status: "success", message: "Hosted Link", data: { link: `https://checkout.flutterwave.com/v3/hosted/pay/${body.tx_ref}` } }); }
    if (url.pathname === "/transactions/verify_by_reference") { const t = txs.get(url.searchParams.get("tx_ref")!); return t ? send(200, { status: "success", message: "Transaction fetched successfully", data: t }) : send(404, { status: "error", message: "No transaction was found for this id", data: null }); }
    if (url.pathname === "/refunds") return send(200, { status: "success", data: refunds.filter((r) => r.id === url.searchParams.get("id")).map((r) => ({ amount_refunded: r.amount, comments: r.comments })) });
    const m = url.pathname.match(/^\/transactions\/(\w+)\/refund$/);
    if (m) { refunds.push({ id: m[1]!, amount: Number(body.amount), comments: body.comments }); if (loseNext) { loseNext = false; return send(504, { status: "error", message: "timeout" }); } return send(200, { status: "success", data: {} }); }
    send(404, { status: "error" });
  });
  await new Promise<void>((ok) => s.listen(0, ok));
  let id = 900;
  return { cfg: { key: "FLWSECK_TEST-x", url: `http://127.0.0.1:${(s.address() as AddressInfo).port}` }, asked, refunds,
    pay: (ref: string, amount: number, o: object = {}) => txs.set(ref, { id: ++id, tx_ref: ref, amount, currency: "NGN", status: "successful", customer: { name: "Test Card" }, ...o }),
    set down(v: boolean) { down = v; }, loseNextAnswer() { loseNext = true; }, close: () => { s.closeAllConnections(); s.close(); } };
}
async function shopWithCards(cfg: object = {}) {
  const flw = await fakeFlutterwave(), l = await lab({ cfg: { flutterwave: flw.cfg, reconcileEveryMs: 60_000, ...cfg } }), s = await l.shop();
  const card = async () => { const r = await s.call("POST", "/api/pay/card", s.customer, {}); return { ...r, ref: String(r.data.link ?? "").split("/").at(-1)! }; };
  const back = (ref: string) => fetch(`${l.cfg.baseUrl}/paid?status=successful&tx_ref=${ref}&transaction_id=1`, { redirect: "manual" });
  return { flw, l, s, card, back, done: async () => { await l.stop(); flw.close(); } };
}

test("a live card key is refused at start-up", () => {
  assert.throws(() => flutterwaveConfig({ FLUTTERWAVE_SECRET_KEY: "FLWSECK-live" }), /test key/);
  assert.equal(flutterwaveConfig({}), null);
});

test("a card payment releases the goods only after Flutterwave itself confirms it", async () => {
  const { flw, l, s, card, back, done } = await shopWithCards();
  try {
    assert.equal((await card()).status, 409);
    const o = await s.order(), c = await card();
    assert.equal(flw.asked[0].amount, "37000.00"); assert.equal(flw.asked[0].currency, "NGN"); assert.match(flw.asked[0].redirect_url, /\/paid$/);
    // The address says "successful", but Flutterwave has no such payment.
    assert.equal((await back(c.ref)).headers.get("location"), "/#paid");
    await until("the check to finish", async () => (await s.state()).events.some((e) => e.type === "credit.unconfirmed"));
    assert.equal((await s.state()).order!.status, "awaiting_payment");
    flw.pay(c.ref, 37_000, { status: "failed" }); await back(c.ref); await sleep(300);
    assert.equal((await s.state()).order!.status, "awaiting_payment");
    flw.pay(c.ref, 37_000, { currency: "USD" }); await back(c.ref); await sleep(300);
    assert.equal((await s.state()).order!.status, "awaiting_payment");
    flw.pay(c.ref, 37_000); await Promise.all([back(c.ref), back(c.ref), back(c.ref)]);
    await s.status("dispatched");
    assert.equal(l.shipments(o.id), 1);
    assert.equal(l.db.get<{ n: number }>("SELECT COUNT(*) n FROM evidence WHERE order_id=? AND source='Flutterwave'", o.id)!.n, 1);
  } finally { await done(); }
});

test("an unknown or made-up card reference asks nobody anything", async () => {
  const { l, back, done } = await shopWithCards();
  try {
    for (const ref of ["cfm_ord_x_000000000000", "'; DROP TABLE orders", "1234567890"]) assert.equal((await back(encodeURIComponent(ref))).headers.get("location"), "/");
    assert.equal(l.db.get<{ n: number }>("SELECT COUNT(*) n FROM jobs WHERE kind='card'")!.n, 0);
  } finally { await done(); }
});

test("a card payment is found even if the customer closes the page and Flutterwave is down for a while", async () => {
  const { flw, l, s, card, done } = await shopWithCards({ reconcileEveryMs: 300 });
  try {
    const o = await s.order(), c = await card();
    flw.down = true; flw.pay(c.ref, 37_000); await sleep(900);
    assert.ok(l.db.get<{ n: number }>("SELECT COUNT(*) n FROM jobs WHERE kind='card' AND status<>'done'")!.n <= 1);
    flw.down = false;
    await s.status("dispatched", 20_000); assert.equal(l.shipments(o.id), 1);
  } finally { await done(); }
});

test("a refund goes back to each source once, never more than it paid", async () => {
  const { flw, l, s, card, back, done } = await shopWithCards();
  try {
    const o = await s.order(); await s.pay(o.pay_account!, 1_700_000);
    await until("the part payment", async () => (await s.state()).messages.some((m) => /left to pay/.test(m.text)));
    const c = await card(); assert.equal(flw.asked.at(-1).amount, "20000.00");
    flw.pay(c.ref, 20_000); await back(c.ref); await s.status("dispatched");
    await s.call("POST", "/api/demo/deliver", s.seller, {}); await s.status("delivered");
    flw.loseNextAnswer(); // The refund goes through but the answer is lost, so it will be tried again.
    await s.say("The shirts are torn, I want a refund"); await s.decide("approve");
    await until("both parts to be sent", async () => (await s.state()).events.filter((e) => e.type === "refund.sent").length === 2, 20_000);
    assert.deepEqual(flw.refunds.map((r) => r.amount), [20_000]);
    assert.equal(l.refunded(o.id), 1_700_000);
    assert.equal(l.db.get<{ status: string }>("SELECT status FROM refunds WHERE order_id=?", o.id)!.status, "sent");
  } finally { await done(); }
});
