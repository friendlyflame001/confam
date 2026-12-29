import { evidenceFor, getOrder, marketOf, moneyIn, orderOfAccount, refundsTotal, restock, say, shopOfAccount } from "../core/repo.ts";
import { received } from "../gate/policy.ts";
import { parseAction } from "../gate/actions.ts";
import { OVER_LIMIT, Refused, type CardPayments } from "../payments/flutterwave.ts";
import { http } from "../payments/provider.ts";
import { handleChat } from "./chat.ts";
import { enqueue } from "./queue.ts";
import { askWhose, recordCredit, settle } from "./settle.ts";
import type { JobContext } from "./worker.ts";

type Handler = (ctx: JobContext) => Promise<void>;

/**
 * Tell the customer something about an order, through the same reply check as an agent. If the check
 * refuses our own wording, that is logged as a fault, but it never undoes the work being reported.
 */
function tell(ctx: JobContext, orderId: string, text: string) {
  const o = getOrder(ctx.deps.db, orderId)!;
  const r = ctx.deps.gate.act({ shopId: o.shop_id, customerId: o.customer_id, orderId, jobId: ctx.job.id, actor: "system" }, { name: "reply", args: { text } });
  if (r.status !== "done") ctx.log("notice.withheld", "system", { reason: r.message }, orderId);
}
const courier = <T>(ctx: JobContext, path: string, body?: object) =>
  http<T>(`${ctx.deps.cfg.baseUrl}/world/courier${path}`, {
    method: body ? "POST" : "GET", headers: { authorization: `Bearer ${ctx.deps.cfg.worldKey}`, "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

/**
 * Send money back to a card. Flutterwave has no key for repeated requests and no way to look one up, so
 * when an answer is lost we ask again only if its own limit would refuse a second payment. Otherwise a
 * person has to look: a late refund can be fixed, one paid twice is gone.
 */
async function refundCard(ctx: JobContext, card: CardPayments): Promise<boolean> {
  const { db } = ctx.deps, p = ctx.job.payload;
  const unsure = !!db.get("SELECT 1 FROM steps WHERE job_id=? AND name='sending'", ctx.job.id);
  if (unsure) {
    const paid = db.get<{ n: number }>("SELECT amount n FROM evidence WHERE source=? AND kind='bank_credit' AND external_id=?", card.name, p.card)!.n;
    const sent = db.get<{ n: number }>("SELECT COALESCE(SUM(json_extract(payload,'$.amount')),0) n FROM jobs WHERE shop_id=? AND kind='send_refund' AND status='done' AND json_extract(payload,'$.card')=?", ctx.job.shop_id, p.card)!.n;
    if (sent + 2 * p.amount <= paid) {
      ctx.tx("save", () => {
        db.run("UPDATE refunds SET status='check' WHERE id=?", p.refundId);
        ctx.log("refund.unsure", card.name, { amount: p.amount });
        tell(ctx, p.orderId, "The seller is checking on your refund with the card company.");
      });
      return false;
    }
  } else ctx.tx("sending", () => true);
  try { await card.refund({ idem: p.idem, amount: p.amount, credit: p.card }); }
  catch (e) {
    if (e instanceof Refused && unsure && OVER_LIMIT.test(e.message)) return true; // The first request did go through.
    if (e instanceof Refused && !unsure) db.run("DELETE FROM steps WHERE job_id=? AND name='sending'", ctx.job.id); // A clear no: nothing was sent, so trying later is safe.
    throw e;
  }
  return true;
}

export const HANDLERS: Record<string, Handler> = {
  chat: handleChat,

  async open_account(ctx) {
    const { db, bank, cfg } = ctx.deps, { orderId, ref } = ctx.job.payload;
    const acc = await ctx.step("open", () => bank.open(ref));
    ctx.tx("save", () => {
      const o = getOrder(db, orderId)!;
      db.run("INSERT INTO pay_accounts VALUES (?,?) ON CONFLICT DO NOTHING", acc.account, orderId);
      if (o.status !== "awaiting_payment" || o.pay_account) return;
      db.run("UPDATE orders SET pay_account=? WHERE id=?", acc.account, orderId);
      // Money can already be here: it was sent for this order just before the customer changed it.
      const got = received({ credits: evidenceFor(db, orderId).filter((e) => e.kind === "bank_credit"), refunded: refundsTotal(db, orderId) });
      if (got >= o.total) settle(db, ctx.deps.gate, { shopId: o.shop_id, jobId: ctx.job.id }, orderId, got, true);
      else tell(ctx, orderId, `Please transfer ${moneyIn(db, ctx.job.shop_id)(o.total - got)} to account ${acc.account}. It belongs to this order only.`);
      enqueue(db, { shopId: o.shop_id, key: `reconcile:${orderId}`, kind: "reconcile", payload: { orderId }, runAt: Date.now() + cfg.reconcileEveryMs });
    });
  },

  /** A signed webhook only tells us to go and ask the bank ourselves. */
  async credit(ctx) {
    const { bank, db, gate } = ctx.deps, shopId = ctx.job.shop_id;
    const c = await ctx.step("ask_bank", () => bank.fetch(ctx.job.payload.externalId));
    if (c && shopOfAccount(db, c.account) !== shopId) throw new Error("The bank's record is for another shop's account.");
    if (!c?.settled) return ctx.log("credit.unconfirmed", bank.name, { externalId: ctx.job.payload.externalId });
    ctx.tx("record", () => {
      const r = recordCredit(ctx, c, bank.name, shopId);
      if (r.fresh && r.orderId) settle(db, gate, { shopId, jobId: ctx.job.id }, r.orderId, c.amount, true);
      else if (r.fresh) askWhose(db, gate, { shopId, jobId: ctx.job.id }, r.id, c.amount);
    });
  },

  /** Someone came back from the card page. That proves nothing, so ask the card company about our own reference. */
  async card(ctx) {
    const { card, db, gate } = ctx.deps, shopId = ctx.job.shop_id, { ref } = ctx.job.payload;
    if (!card) return;
    const c = await ctx.step("ask", () => card.find(ref)), want = marketOf(db, shopId).currency;
    if (!c?.settled || c.currency !== want) return ctx.log("credit.unconfirmed", card.name, { ref, reason: c?.settled ? `It was paid in ${c.currency}, not ${want}.` : "No finished payment." }, orderOfAccount(db, ref));
    ctx.tx("record", () => {
      const r = recordCredit(ctx, c, card.name, shopId);
      if (r.fresh && r.orderId) settle(db, gate, { shopId, jobId: ctx.job.id }, r.orderId, c.amount, true);
    });
  },

  /** Catches transfers whose webhook never came. Keeps a slower watch after the order is settled, so a second payment is not lost either. */
  async reconcile(ctx) {
    const { bank, db, gate, cfg } = ctx.deps, { orderId } = ctx.job.payload, shopId = ctx.job.shop_id;
    const o = getOrder(db, orderId)!;
    if (!o.pay_account || Date.now() - o.created_at > 24 * 3_600_000) return;
    const found = await ctx.step("list", () => bank.list(o.pay_account!));
    // Money sent to the shop's general account can lose its webhook too.
    const general = db.get<{ g: string }>("SELECT general_account g FROM shops WHERE id=?", shopId)!.g;
    const loose = o.status === "awaiting_payment" ? await ctx.step("list_general", () => bank.list(general)) : [];
    ctx.tx("record", () => {
      for (const c of [...found, ...loose].filter((c) => c.settled)) {
        const r = recordCredit(ctx, c, bank.name, shopId);
        if (r.fresh && r.orderId) settle(db, gate, { shopId, jobId: ctx.job.id }, r.orderId, c.amount, true);
        else if (r.fresh) askWhose(db, gate, { shopId, jobId: ctx.job.id }, r.id, c.amount);
      }
      // A card customer may have closed the page before coming back to us.
      if (ctx.deps.card) for (const { account } of db.all<{ account: string }>("SELECT account FROM pay_accounts WHERE order_id=? AND account LIKE 'cfm%' ORDER BY rowid DESC LIMIT 5", orderId))
        if (!db.get("SELECT 1 FROM evidence WHERE order_id=? AND json_extract(data,'$.account')=?", orderId, account)
          && !db.get("SELECT 1 FROM jobs WHERE queue_key=? AND status IN ('queued','running')", `card:${account}`)) enqueue(db, { shopId, key: `card:${account}`, kind: "card", payload: { ref: account, orderId } });
      const every = getOrder(db, orderId)!.status === "awaiting_payment" ? cfg.reconcileEveryMs : cfg.lateReconcileEveryMs;
      enqueue(db, { shopId, key: `reconcile:${orderId}`, kind: "reconcile", payload: { orderId }, runAt: Date.now() + every });
    });
  },

  async expire_order(ctx) {
    const { db } = ctx.deps, { orderId, expires } = ctx.job.payload;
    ctx.tx("expire", () => {
      const o = getOrder(db, orderId)!;
      if (o.status !== "awaiting_payment" || o.expires_at !== expires) return;
      const paid = db.get<{ n: number }>("SELECT COUNT(*) n FROM evidence WHERE order_id=? AND kind='bank_credit'", orderId)!.n;
      if (paid) return; // Part-paid orders wait for a person.
      restock(db, o);
      db.run("UPDATE orders SET status='expired' WHERE id=?", orderId);
      ctx.log("order.expired", "timer", {}, orderId);
      tell(ctx, orderId, "The time to pay for this order has run out, so I've put the items back. Message me if you still want them.");
    });
  },

  async dispatch(ctx) {
    const { db } = ctx.deps, p = ctx.job.payload;
    // Safe to repeat: the courier returns the same shipment for the same key.
    const s = await courier<{ id: string }>(ctx, "/dispatch", p);
    ctx.failpoint("after_courier_call");
    ctx.tx("save", () => {
      db.run("UPDATE orders SET status='dispatched', tracking=? WHERE id=? AND status='releasing'", s.id, p.orderId);
      ctx.log("courier.booked", "courier", { tracking: s.id, attempt: ctx.job.attempts });
      tell(ctx, p.orderId, `Your order is on its way. Tracking number: ${s.id}.`);
    });
  },

  async send_refund(ctx) {
    const { db, bank, card } = ctx.deps, p = ctx.job.payload;
    if (p.card && !card) throw new Error("This refund goes back to a card, but card payments are switched off.");
    if (p.card && !(await refundCard(ctx, card!))) return;
    if (!p.card) await bank.refund({ idem: p.idem, permit: p.permit, amount: p.amount });
    ctx.tx("save", () => {
      if (!db.get("SELECT 1 FROM jobs WHERE shop_id=? AND kind='send_refund' AND id<>? AND status<>'done' AND json_extract(payload,'$.refundId')=?", ctx.job.shop_id, ctx.job.id, p.refundId)) db.run("UPDATE refunds SET status='sent' WHERE id=?", p.refundId);
      ctx.log("refund.sent", p.card ? card!.name : bank.name, { amount: p.amount });
      tell(ctx, p.orderId, `Your refund of ${moneyIn(db, ctx.job.shop_id)(p.amount)} has been sent.`);
    });
  },

  /** The seller answered. Run the exact action they saw; no model gets to rephrase it. */
  async approval_decided(ctx) {
    const { db, gate } = ctx.deps;
    ctx.tx("apply", () => {
      const a = db.get<{ id: number; order_id: string; action: string; args: string; status: string }>("SELECT * FROM approvals WHERE id=?", ctx.job.payload.approvalId)!;
      const o = getOrder(db, a.order_id)!;
      if (a.status !== "approved") {
        const what = { refund: "a refund", give_discount: "the discount", attach_payment: "that transfer" }[a.action] ?? "that";
        return tell(ctx, o.id, a.action === "attach_payment" ? "The seller could not match that transfer to your order. Please use the account number for this order." : `The seller did not agree to ${what}.`);
      }
      const p = parseAction(a.action, JSON.parse(a.args));
      if (!p.ok) throw new Error(p.error);
      const r = gate.act({ shopId: o.shop_id, customerId: o.customer_id, orderId: o.id, jobId: ctx.job.id, actor: "seller" }, p.action);
      if (r.status !== "done") db.run("UPDATE approvals SET used_at=? WHERE id=?", Date.now(), a.id); // It answered a question about an order that has since changed.
      if (r.status === "waiting_for_seller") return tell(ctx, o.id, "Your order changed before the seller answered, so I've asked them again with the new details.");
      if (r.status !== "done") return say(db, o.shop_id, o.customer_id, "Something changed on this order before the seller answered, so nothing was done. Please ask again.", "system");
      if (a.action === "give_discount") tell(ctx, o.id, `Good news: the seller agreed. Your new total is ${moneyIn(db, ctx.job.shop_id)(getOrder(db, o.id)!.total)}. Shall I open payment for it?`);
      if (a.action === "attach_payment") {
        const c = db.get<{ amount: number }>("SELECT amount FROM evidence WHERE id=?", JSON.parse(a.args).credit_id)!;
        settle(db, gate, { shopId: o.shop_id, jobId: ctx.job.id }, o.id, c.amount, true);
      }
    });
  },

  /** The seller sorted out a dispute. If the order was already paid for, it can go now. */
  async dispute_closed(ctx) {
    const { db, gate } = ctx.deps, { orderId } = ctx.job.payload;
    ctx.tx("apply", () => {
      tell(ctx, orderId, "The seller has looked at the problem you raised and closed it.");
      const o = getOrder(db, orderId)!, got = received({ credits: evidenceFor(db, orderId).filter((e) => e.kind === "bank_credit"), refunded: refundsTotal(db, orderId) });
      if (o.status === "awaiting_payment" && !o.dispute && got > 0) settle(db, gate, { shopId: o.shop_id, jobId: ctx.job.id }, orderId, got, true);
    });
  },

  async delivery(ctx) {
    const { db } = ctx.deps;
    const { shipment: s } = await ctx.step("ask_courier", () => courier<{ shipment: { id: string; order_id: string; status: string } | null }>(ctx, `/shipments/${ctx.job.payload.id}`));
    if (s?.status !== "delivered") return;
    ctx.tx("save", () => {
      const r = db.run("INSERT INTO evidence (shop_id,order_id,kind,source,external_id,data,ts) VALUES (?,?,'delivery','courier',?,'{}',?) ON CONFLICT DO NOTHING", ctx.job.shop_id, s.order_id, s.id, Date.now());
      if (!r.changes) return;
      db.run("UPDATE orders SET status='delivered' WHERE id=? AND status='dispatched'", s.order_id);
      ctx.log("evidence.delivery", "courier", { tracking: s.id }, s.order_id);
      tell(ctx, s.order_id, "Your order has been delivered. Thank you for buying from us!");
    });
  },
};
