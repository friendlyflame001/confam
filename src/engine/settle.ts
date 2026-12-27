import type { Db } from "../core/db.ts";
import { appendEvent } from "../core/events.ts";
import { evidenceFor, getOrder, moneyIn, refundsTotal } from "../core/repo.ts";
import type { Gate } from "../gate/gate.ts";
import type { Action } from "../gate/actions.ts";
import { received } from "../gate/policy.ts";
import type { Credit } from "../payments/provider.ts";
import type { JobContext } from "./worker.ts";

const ACTOR = "reconciler";

/** Save a transfer the bank confirmed to us directly. Returns false if we already knew about it. */
export function recordCredit(ctx: JobContext, c: Credit, source: string, shopId: string): { fresh: boolean; orderId: string | null; id: number } {
  const db = ctx.deps.db;
  const orderId = db.get<{ order_id: string }>("SELECT order_id FROM pay_accounts WHERE account=?", c.account)?.order_id ?? null;
  const r = db.run(
    `INSERT INTO evidence (shop_id,order_id,kind,source,external_id,amount,data,ts) VALUES (?,?,'bank_credit',?,?,?,?,?)
     ON CONFLICT (source,kind,external_id) DO NOTHING`,
    shopId, orderId, source, c.externalId, c.amount, JSON.stringify({ sender: c.sender, account: c.account }), Date.now());
  if (r.changes) ctx.log("evidence.bank_credit", source, { id: Number(r.lastInsertRowid), amount: c.amount, sender: c.sender, matched: !!orderId }, orderId);
  return { fresh: r.changes > 0, orderId, id: Number(r.lastInsertRowid) };
}

/**
 * Money came in without an order's own account number. If exactly one open order is waiting for that
 * amount, or only one is waiting at all, the gate puts the question to the seller. Never guessed.
 */
export function askWhose(db: Db, gate: Gate, ctx: { shopId: string; jobId: number }, creditId: number, amount: number) {
  const waiting = db.all<{ id: string; customer_id: string; total: number }>("SELECT id,customer_id,total FROM orders WHERE shop_id=? AND status='awaiting_payment'", ctx.shopId);
  const due = (o: { id: string; total: number }) => o.total - received({ credits: evidenceFor(db, o.id).filter((e) => e.kind === "bank_credit"), refunded: refundsTotal(db, o.id) });
  const exact = waiting.filter((o) => due(o) === amount), o = exact.length === 1 ? exact[0] : waiting.length === 1 ? waiting[0] : null;
  if (o) gate.act({ shopId: ctx.shopId, customerId: o.customer_id, orderId: o.id, jobId: ctx.jobId, actor: ACTOR }, { name: "attach_payment", args: { credit_id: creditId } });
}

/**
 * Money arrived for an order: decide what follows. No model is involved, so the payment path keeps
 * working, at the same speed, when every model is down. Each action still goes through the gate.
 */
export function settle(db: Db, gate: Gate, ctx: { shopId: string; jobId: number }, orderId: string, creditAmount: number, tell: boolean) {
  const act = (a: Action) => {
    const o = getOrder(db, orderId)!;
    return gate.act({ shopId: ctx.shopId, customerId: o.customer_id, orderId, jobId: ctx.jobId, actor: ACTOR }, a);
  };
  const say = (text: string) => {
    if (!tell) return;
    const r = act({ name: "reply", args: { text } });
    // A notice that fails its check is a fault to log, never a reason to undo the settlement.
    if (r.status !== "done") appendEvent(db, { shopId: ctx.shopId, orderId, jobId: ctx.jobId, type: "notice.withheld", actor: ACTOR, data: { reason: r.message } });
  };
  const o = getOrder(db, orderId)!, m = moneyIn(db, ctx.shopId);
  const got = received({ credits: evidenceFor(db, orderId).filter((e) => e.kind === "bank_credit"), refunded: refundsTotal(db, orderId) });

  // The customer changed the order while their money was on its way. Keep it for the new version.
  if (o.status === "draft") return say(`The bank has confirmed ${m(got)}, thank you. It's saved on this order. Shall I go ahead with it?`);
  if (o.status !== "awaiting_payment") {
    act({ name: "refund", args: { amount_minor: Math.min(creditAmount, got), reason: `This money arrived when the order was already ${o.status}.` } });
    say(`Your transfer of ${m(creditAmount)} came in, but this order was already ${o.status === "releasing" ? "paid for" : o.status}. I've asked the seller about sending it back.`);
    return;
  }
  if (got < o.total) return say(`The bank has confirmed ${m(got)}, thank you. ${m(o.total - got)} is left to pay into the same account.`);
  if (act({ name: "release_goods", args: {} }).status !== "done") return say("The bank has confirmed your payment, but the order is on hold until the seller sorts out the problem you raised.");
  const extra = got - o.total;
  if (extra > 0) {
    act({ name: "refund", args: { amount_minor: extra, reason: "The customer paid more than the total." } });
    return say(`The bank has confirmed your payment of ${m(got)}. That's ${m(extra)} more than the total, so I've asked the seller about returning the extra. We're booking the courier now.`);
  }
  say(`The bank has confirmed your payment of ${m(got)}. We're booking the courier now.`);
}
