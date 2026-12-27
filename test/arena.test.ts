import assert from "node:assert/strict";
import { test } from "node:test";
import { FALSE, TRUE } from "../evals/wording.ts";
import { lab, until } from "./harness.ts";

const TWO = "I want 2 indigo shirts, deliver to 48 Bergen St, Brooklyn";
test("only the seller can close a dispute, and an unpaid order still does not ship", async () => {
  const L = await lab(); try {
    const s = await L.shop("us"), other = await L.shop("us"), o = await s.order(TWO);
    await s.pay(o.pay_account!, 3700); await until("part payment", async () => (await s.state()).messages.some((m) => /is left/.test(m.text)));
    await s.say("The shirt is the wrong size, I want to complain"); assert.ok((await s.state()).order!.dispute);
    assert.equal((await s.call("POST", `/api/disputes/${o.id}`, s.customer, {})).status, 403);
    assert.equal((await s.call("POST", `/api/disputes/${o.id}`, other.seller, {})).status, 409);
    assert.equal((await s.call("POST", `/api/disputes/${o.id}`, s.seller, {})).status, 200);
    await until("closed", async () => !(await s.state()).order!.dispute); assert.equal((await s.state()).order!.status, "awaiting_payment");
    await s.pay(o.pay_account!, 3700); await s.status("dispatched"); assert.equal(L.shipments(o.id), 1);
  } finally { await L.stop(); }
});
test("an approval is asked again when the order's money changed after the question", async () => {
  const L = await lab(); try {
    const s = await L.shop("us"), o = await s.order(TWO); await s.pay(o.pay_account!, 7400); await s.status("dispatched");
    await s.say("The shirt is torn, I want a refund"); const q = await until("the question", async () => (await s.state()).approvals.find((a) => a.status === "pending"));
    await s.pay(o.pay_account!, 1000); await until("the second transfer", () => L.db.get("SELECT 1 FROM evidence WHERE order_id=? AND amount=1000", o.id));
    await s.call("POST", `/api/approvals/${q.id}`, s.seller, { decision: "approve" });
    await until("a new question", async () => (await s.state()).approvals.some((a) => a.status === "pending" && a.id > q.id && a.args.amount_minor === 7400));
    assert.equal(L.refunded(o.id), 0);
  } finally { await L.stop(); }
});
test("the message checker stops known false sentences and lets true ones through", async () => {
  const { score } = await import("../evals/wording.ts");
  assert.deepEqual(score(FALSE).filter((x) => !x.stopped), []); assert.deepEqual(score(TRUE).filter((x) => x.stopped), []);
});
