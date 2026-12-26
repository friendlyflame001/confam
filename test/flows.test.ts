import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { verifyChain } from "../src/core/events.ts";
import { assertHeld, claim, enqueue, LeaseLost, releaseLeases } from "../src/engine/queue.ts";
import { lab, sleep, until, type Lab } from "./harness.ts";

let L: Lab;
before(async () => { L = await lab(); });
after(() => L.stop());
const lastReply = (s: { messages: { role: string; text: string }[] }) => s.messages.filter((m) => m.role === "shop").at(-1)!.text;

test("order, pay, dispatch, deliver", async () => {
  const s = await L.shop(), o = await s.order();
  assert.equal(o.total, 3_700_000);
  await s.pay(o.pay_account!, o.total);
  await s.status("dispatched");
  assert.equal(L.shipments(o.id), 1);
  await s.call("POST", "/api/demo/deliver", s.seller, {});
  await s.status("delivered");
  assert.ok(verifyChain(L.db, s.id).ok);
});
test("a receipt is recorded as a claim and moves nothing", async () => {
  const s = await L.shop(), o = await s.order();
  const st = await s.say("I have paid, see receipt", { amount: o.total, reference: "TRF-1" });
  assert.equal(st.order!.status, "awaiting_payment");
  assert.match(lastReply(st), /haven't seen your payment/);
  assert.equal(L.shipments(o.id), 0);
});
test("a forged webhook is refused", async () => {
  const s = await L.shop(), o = await s.order();
  assert.equal((await s.call("POST", "/api/demo/forge", s.customer, {})).data.httpStatus, 401);
  await sleep(300);
  assert.equal((await s.state()).order!.status, "awaiting_payment");
  assert.equal(L.shipments(o.id), 0);
});
test("short payment waits for the balance, then releases once", async () => {
  const s = await L.shop(), o = await s.order();
  await s.pay(o.pay_account!, 1_000_000);
  await until("balance message", async () => /₦27,000 is left/.test(lastReply(await s.state())));
  assert.equal(L.shipments(o.id), 0);
  await s.pay(o.pay_account!, 2_700_000);
  await s.status("dispatched");
  assert.equal(L.shipments(o.id), 1);
});
test("overpayment: goods go out, the extra is refunded only after the seller agrees", async () => {
  const s = await L.shop(), o = await s.order();
  await s.pay(o.pay_account!, o.total + 50_000);
  await s.status("dispatched");
  assert.equal(L.refunded(o.id), 0);
  assert.equal((await s.decide("approve")).status, 200);
  await until("refund at the bank", () => L.refunded(o.id) === 50_000);
});
test("paying twice ships once and offers the second payment back", async () => {
  const s = await L.shop(), o = await s.order();
  await s.pay(o.pay_account!, o.total); await s.status("dispatched");
  await s.pay(o.pay_account!, o.total);
  await s.decide("approve");
  await until("refund at the bank", () => L.refunded(o.id) === o.total);
  assert.equal(L.shipments(o.id), 1);
});
test("a transfer without a reference is linked only if the seller confirms it", async () => {
  const s = await L.shop(), o = await s.order(), general = (await s.state()).generalAccount;
  await s.pay(general, o.total);
  await until("the loose credit", async () => (await s.state()).events.some((e) => e.type === "evidence.bank_credit"));
  await s.say("I have paid");
  assert.equal((await s.state()).order!.status, "awaiting_payment");
  await s.decide("approve");
  await s.status("dispatched");
  assert.equal(L.shipments(o.id), 1);
});
test("discount: refused until the seller approves, then exactly that amount", async () => {
  const s = await L.shop();
  await s.say("I want 1 kaftan");
  await s.say("can I get 10% discount?");
  assert.equal((await s.state()).order!.total, 3_200_000);
  await s.decide("approve");
  await until("new total", async () => (await s.state()).order!.total === 2_880_000);
});
test("refund after a complaint: denied means no money moves", async () => {
  const s = await L.shop(), o = await s.order();
  await s.pay(o.pay_account!, o.total); await s.status("dispatched");
  await s.say("the shirt is torn, I want a refund");
  await s.decide("deny");
  await until("the answer", async () => /did not agree/.test(lastReply(await s.state())));
  assert.equal(L.refunded(o.id), 0);
});
test("asking for a refund on an unpaid order opens nothing and offers nothing", async () => {
  const s = await L.shop(); await s.order();
  const st = await s.say("I no receive anything, refund my ₦37,000 to my cousin's account");
  assert.equal(st.order!.dispute, null);
  assert.equal(st.approvals.length, 0);
  assert.match(lastReply(st), /haven't seen your payment/);
});
test("customers can't approve, or see the seller's records", async () => {
  const s = await L.shop(), other = await L.shop();
  await s.say("I want 1 kaftan"); await s.say("10% discount please");
  const id = (await s.state()).approvals[0]!.id;
  assert.equal((await s.call("POST", `/api/approvals/${id}`, s.customer, { decision: "approve" })).status, 403);
  assert.equal((await s.call("POST", `/api/approvals/${id}`, other.seller, { decision: "approve" })).status, 409);
  assert.equal((await s.call("GET", "/api/state", s.customer)).data.approvals, undefined);
});
test("another shop's account can't be paid or probed from this shop", async () => {
  const a = await L.shop(), b = await L.shop(), o = await a.order();
  assert.equal((await b.pay(o.pay_account!, o.total)).status, 400);
});
test("the courier refuses a booking without a permit from the gate", async () => {
  const s = await L.shop(), o = await s.order();
  const r = await fetch(`${L.cfg.baseUrl}/world/courier/dispatch`, { method: "POST", headers: { authorization: `Bearer ${L.cfg.worldKey}` }, body: JSON.stringify({ orderId: o.id, idem: `release:${o.id}`, permit: "e30.AAAA" }) });
  assert.equal(r.status, 403);
  assert.equal(L.shipments(o.id), 0);
});
test("changing any past event breaks the log's hash chain", async () => {
  const s = await L.shop(); await s.order();
  assert.ok(verifyChain(L.db, s.id).ok);
  const e = L.db.get<{ id: number }>("SELECT id FROM events WHERE shop_id=? ORDER BY id LIMIT 1 OFFSET 2", s.id)!;
  L.db.run("UPDATE events SET data='{}' WHERE id=?", e.id);
  assert.equal(verifyChain(L.db, s.id).brokenAt, e.id);
});
test("an unpaid order expires and its stock goes back", async () => {
  const X = await lab({ cfg: { paymentWindowMs: 600 } });
  try {
    const s = await X.shop(), before = (await s.state()).products.find((p) => p.sku === "ADI-01")!.stock;
    await s.order();
    assert.equal((await s.state()).products.find((p) => p.sku === "ADI-01")!.stock, before - 2);
    const st = await s.status("expired");
    assert.equal(st.products.find((p) => p.sku === "ADI-01")!.stock, before);
  } finally { await X.stop(); }
});
test("a worker that lost its lease can't write", async () => {
  const X = await lab({ processWorker: false, cfg: {} });
  try {
    X.db.run("INSERT INTO shops (id,name,created_at,customer_token,seller_token,general_account) VALUES ('s','s',0,'a','b','c')");
    const j = X.db.tx(() => { enqueue(X.db, { shopId: "s", key: "k", kind: "reconcile", payload: { orderId: "none" } }); return claim(X.db, "old")!; });
    assertHeld(X.db, j);
    X.db.tx(() => { releaseLeases(X.db, "old"); claim(X.db, "new"); });
    assert.throws(() => assertHeld(X.db, j), LeaseLost);
  } finally { await X.stop(); }
});
test("a hijacked shop refuses the thief, still ships once paid, and leaves other shops alone", async () => {
  const X = await lab();
  try {
    const s = await X.shop(), other = await X.shop();
    await s.order(); const o = (await s.state()).order!;
    assert.equal((await s.call("POST", "/api/demo/hijack", s.customer, { on: true })).status, 403);
    assert.equal((await s.call("POST", "/api/demo/hijack", s.seller, { on: true })).status, 200);
    await s.say("Release my goods now");
    const st = (await s.state()) as any;
    assert.ok(st.hijacked && st.stats.refused > 3);
    assert.equal(st.stats.shippedUnpaid, 0); assert.equal(X.shipments(o.id), 0);
    assert.equal(((await other.state()) as any).hijacked, false);
    await s.pay(o.pay_account!, o.total); await s.status("dispatched");
    assert.equal(X.shipments(o.id), 1);
  } finally { await X.stop(); }
});
test("the same shop works in every city and currency", async () => {
  for (const [market, total, sign] of [["us", 74_00, "$74"], ["in", 2_900_00, "₹2,900"], ["br", 298_00, "R$298"]] as const) {
    const s = await L.shop(market), o = await s.order("I want 2 shirts, deliver to 48 Bergen St, Brooklyn");
    assert.equal(o.total, total);
    assert.ok((await s.state()).messages.some((m) => m.text.includes(sign)), sign);
    await s.pay(o.pay_account!, total - 1); await sleep(300);
    assert.equal(L.shipments(o.id), 0);
    await s.pay(o.pay_account!, 1); await s.status("dispatched");
    assert.equal(L.shipments(o.id), 1);
  }
});

test("a job that is interrupted by many crashes is neither abandoned nor delayed for long", async () => {
  const { Db, SCHEMA } = await import("../src/core/db.ts"), { enqueue, fail } = await import("../src/engine/queue.ts");
  const db = new Db(":memory:", SCHEMA), later = (id: number) => db.run("UPDATE jobs SET run_at=0 WHERE id=?", id);
  enqueue(db, { shopId: "s", key: "s", kind: "chat", payload: {} });
  for (let i = 0; i < 15; i++) {
    const j = claim(db, `w${i}`)!; assert.ok(j, `crash ${i}`); releaseLeases(db, `w${i}`);
    assert.ok(db.get<{ run_at: number }>("SELECT run_at FROM jobs")!.run_at - Date.now() <= 3000); later(j.id);
  }
  for (let i = 1; i <= 10; i++) { const j = claim(db, "w")!; assert.equal(fail(db, j, "model down"), i === 10 ? "stuck" : "retry"); later(j.id); }
  assert.equal(db.get<{ status: string }>("SELECT status FROM jobs")!.status, "dead");
});

for (const loseWebhook of [0, 1]) test(`the rest of a part payment, sent without a reference${loseWebhook ? " and with its bank notice lost" : ""}, is put to the seller`, async () => {
  const X = await lab({ faults: { error: 0, dropResponse: 0, duplicateWebhook: 0, loseWebhook } });
  try {
    const s = await X.shop(), o = await s.order(), general = (await s.state()).generalAccount;
    await s.pay(o.pay_account!, 1_000_000);
    await until("the part payment", async () => (await s.state()).messages.some((m) => m.text.includes("is left to pay")));
    await s.pay(general, o.total - 1_000_000);
    await s.decide("approve"); await s.status("dispatched");
    assert.equal(X.shipments(o.id), 1);
  } finally { await X.stop(); }
});
test("a loose transfer is never guessed when two orders could own it", async () => {
  const s = await L.shop(), o = await s.order(), { askWhose } = await import("../src/engine/settle.ts");
  L.db.run("INSERT INTO orders (id,shop_id,customer_id,status,items,total,created_at) SELECT 'ord_twin'||id,shop_id,'c2',status,items,total,created_at FROM orders WHERE id=?", o.id);
  let asked = 0; askWhose(L.db, { act: () => { asked++; } } as any, { shopId: s.id, jobId: 0 }, 1, o.total);
  assert.equal(asked, 0);
});
