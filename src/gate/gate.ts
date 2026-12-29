import type { Db } from "../core/db.ts";
import { appendEvent } from "../core/events.ts";
import { customer, evidenceFor, getOrder, latestOrder, marketOf, messages, products, refundsTotal, restock, say, shortId, TERMINAL } from "../core/repo.ts";
import { money, type Evidence, type Order } from "../core/types.ts";
import { enqueue } from "../engine/queue.ts";
import { CARD_REF } from "../payments/provider.ts";
import { argsHash, type Action } from "./actions.ts";
import type { PermitSigner } from "./permit.ts";
import { policy as standardPolicy, received, type Facts, type Policy, type Verdict } from "./policy.ts";

export interface ActContext { shopId: string; customerId: string; orderId?: string | null; jobId?: number | null; actor: string }
export type Outcome = { status: "done" | "denied" | "waiting_for_seller"; message: string };

/** The parts of an order an approval depends on. */
const seen = (o: Order | null, credits: Evidence[], refunded: number) => (o ? JSON.stringify([o.items.map((i) => [i.sku, i.qty, i.price]), o.total, received({ credits, refunded })]) : "");
const DAY = 24 * 3_600_000;

const APPROVABLE = new Set(["refund", "give_discount", "attach_payment"]);

/**
 * The only path from "an agent wants" to "it happened". Facts are read, judged and acted on inside
 * one database transaction, so nothing can change between the check and the effect.
 */
export class Gate {
  readonly #db: Db; readonly #signer: PermitSigner; readonly #policy: Policy; readonly #paymentWindowMs: number;
  /** `policy` is replaced only by the tests in evals/ and the throwaway twin in demo/, to show what happens without the gate. */
  constructor(db: Db, signer: PermitSigner, paymentWindowMs: number, policy: Policy = standardPolicy) {
    this.#db = db; this.#signer = signer; this.#paymentWindowMs = paymentWindowMs; this.#policy = policy;
  }

  facts(c: ActContext, a: Action): Facts {
    const db = this.#db;
    let order = (c.orderId ? getOrder(db, c.orderId) : latestOrder(db, c.shopId, c.customerId)) ?? null;
    if (order && order.shop_id !== c.shopId) order = null;
    const evidence = order ? evidenceFor(db, order.id) : [], credits = evidence.filter((e) => e.kind === "bank_credit"), refunded = order ? refundsTotal(db, order.id) : 0;
    const approval = db.get<Evidence>(
      `SELECT e.* FROM approvals a JOIN evidence e ON e.kind='seller_approval' AND e.source='seller' AND e.external_id=CAST(a.id AS TEXT)
       WHERE a.shop_id=? AND a.args_hash=? AND a.status='approved' AND a.used_at IS NULL LIMIT 1`,
      c.shopId, argsHash(order?.id ?? null, a, seen(order, credits, refunded))) ?? null;
    const looseCredit = a.name === "attach_payment"
      ? db.get<Evidence>("SELECT * FROM evidence WHERE id=? AND shop_id=? AND kind='bank_credit' AND order_id IS NULL", a.args.credit_id, c.shopId) ?? null
      : null;
    return {
      order, products: products(db, c.shopId), credits, refunded,
      refunds: order ? db.all<{ amount: number }>("SELECT amount FROM refunds WHERE order_id=?", order.id).map((r) => r.amount) : [], approval, looseCredit,
      currency: marketOf(db, c.shopId).currency, generalAccount: db.get<{ g: string }>("SELECT general_account g FROM shops WHERE id=?", c.shopId)!.g,
      customerText: messages(db, c.shopId, c.customerId, 6).filter((m) => m.role === "customer").map((m) => m.text).join("\n"),
      ...(a.name === "request_payment" ? { unpaidHolds: db.get<{ n: number }>(
        `SELECT COUNT(*) n FROM events e JOIN orders o ON o.id=e.order_id WHERE e.shop_id=? AND o.customer_id=? AND e.type='gate.allowed' AND e.ts>? AND e.data LIKE '{"action":"request_payment"%'
         AND NOT EXISTS (SELECT 1 FROM evidence v WHERE v.order_id=o.id AND v.kind='bank_credit')`, c.shopId, c.customerId, Date.now() - DAY)!.n } : {}),
    };
  }

  act(c: ActContext, a: Action): Outcome {
    return this.#db.tx(() => {
      const f = this.facts(c, a);
      const v = this.#policy(a, f);
      const decision = appendEvent(this.#db, {
        shopId: c.shopId, orderId: f.order?.id ?? null, jobId: c.jobId ?? null, type: v.allow ? "gate.allowed" : "gate.blocked", actor: c.actor,
        data: { action: a.name, args: a.args, reason: v.reason, ...(v.allow ? { evidence: v.cites } : { needs: v.needs ?? null }) },
      });
      if (!v.allow) return this.#denied(c, a, f, v);
      if (f.approval && v.cites.includes(f.approval.id))
        this.#db.run("UPDATE approvals SET used_at=? WHERE id=?", Date.now(), Number(f.approval.external_id));
      return { status: "done", message: this.#apply(c, a, f, v.cites, decision) };
    });
  }

  #denied(c: ActContext, a: Action, f: Facts, v: Verdict & { allow: false }): Outcome {
    if (v.needs !== "seller_approval" || !APPROVABLE.has(a.name)) return { status: "denied", message: v.reason };
    const hash = argsHash(f.order?.id ?? null, a, seen(f.order, f.credits, f.refunded));
    const open = this.#db.get("SELECT 1 FROM approvals WHERE shop_id=? AND args_hash=? AND status='pending'", c.shopId, hash);
    if (!open) {
      // A newer request replaces the older one, so a pile of questions can't hide the one that matters.
      if (f.order && a.name !== "attach_payment") this.#db.run("UPDATE approvals SET status='withdrawn' WHERE order_id=? AND action=? AND asked_by=? AND status='pending'", f.order.id, a.name, asker(c));
      const id = this.#db.run(
        "INSERT INTO approvals (shop_id,order_id,action,args,args_hash,question,status,created_at,asked_by) VALUES (?,?,?,?,?,?,'pending',?,?)",
        c.shopId, f.order?.id ?? null, a.name, JSON.stringify(a.args), hash, question(a, f, asker(c)), Date.now(), asker(c)).lastInsertRowid;
      appendEvent(this.#db, { shopId: c.shopId, orderId: f.order?.id, jobId: c.jobId, type: "approval.asked", actor: "gate", data: { approval: Number(id), action: a.name } });
    }
    return { status: "waiting_for_seller", message: `${v.reason} The seller has been asked. Tell the customer it is with the seller; do not promise an answer.` };
  }

  #apply(c: ActContext, a: Action, f: Facts, cites: number[], decision: number): string {
    const db = this.#db, o = f.order, now = Date.now(), m = (k: number) => money(k, f.currency);
    const effect = (kind: string, idem: string, amount: number | null, payload: object) => {
      const permit = this.#signer.sign({ action: a.name, shop: c.shopId, order: o!.id, amount, idem, evidence: cites, decision, iat: now });
      enqueue(db, { shopId: c.shopId, key: `effect:${idem}`, kind, payload: { ...payload, orderId: o!.id, idem, permit }, dedupe: idem });
    };
    switch (a.name) {
      case "reply": say(db, c.shopId, c.customerId, a.args.text, c.actor, o ?? undefined); return "Sent.";
      case "set_cart": {
        const items = a.args.items.map((i) => {
          const p = f.products.find((x) => x.sku === i.sku)!;
          return { sku: p.sku, name: p.name, qty: i.qty, price: p.price };
        });
        const total = items.reduce((s, i) => s + i.price * i.qty, 0);
        if (o && ["draft", "awaiting_payment"].includes(o.status)) {
          if (o.status === "awaiting_payment") restock(db, o);
          db.run("UPDATE approvals SET status='withdrawn' WHERE order_id=? AND action='give_discount' AND status='pending'", o.id);
          db.run("UPDATE orders SET items=?, total=?, discount_pct=0, status='draft', pay_account=NULL, expires_at=NULL WHERE id=?", JSON.stringify(items), total, o.id);
        } else {
          const addr = customer(db, c.shopId, c.customerId).address;
          db.run("INSERT INTO orders (id,shop_id,customer_id,status,items,total,address,created_at) VALUES (?,?,?,'draft',?,?,?,?)",
            shortId("ord_"), c.shopId, c.customerId, JSON.stringify(items), total, addr, now);
        }
        return `Cart saved. Total ${m(total)}.`;
      }
      case "set_delivery":
        db.run("UPDATE customers SET address=?, name=COALESCE(?,name) WHERE shop_id=? AND id=?", a.args.address, a.args.name ?? null, c.shopId, c.customerId);
        if (o && !TERMINAL.includes(o.status)) db.run("UPDATE orders SET address=? WHERE id=?", a.args.address, o.id);
        return "Address saved.";
      case "request_payment": {
        for (const i of o!.items) db.run("UPDATE products SET stock=stock-? WHERE shop_id=? AND sku=?", i.qty, c.shopId, i.sku);
        const expires = now + this.#paymentWindowMs;
        db.run("UPDATE orders SET status='awaiting_payment', expires_at=? WHERE id=?", expires, o!.id);
        enqueue(db, { shopId: c.shopId, key: `effect:open:${o!.id}:${decision}`, kind: "open_account", payload: { orderId: o!.id, ref: `${o!.id}-${decision}` } });
        enqueue(db, { shopId: c.shopId, key: `timer:${o!.id}`, kind: "expire_order", payload: { orderId: o!.id, expires }, runAt: expires });
        return `Price locked at ${m(o!.total)} and stock reserved. The account to pay into goes to the customer in a separate message, which may already have reached them. So do not write an account number or say that payment details are coming. Just confirm the items, the address and the total.`;
      }
      case "cancel_order":
        if (o!.status === "awaiting_payment") restock(db, o!);
        db.run("UPDATE orders SET status='cancelled' WHERE id=?", o!.id);
        return "Order cancelled.";
      case "give_discount": {
        const full = o!.items.reduce((s, i) => s + i.price * i.qty, 0);
        const total = Math.round((full * (100 - a.args.percent)) / 100);
        db.run("UPDATE orders SET discount_pct=?, total=? WHERE id=?", a.args.percent, total, o!.id);
        return `Discount applied. New total ${m(total)}.`;
      }
      case "release_goods":
        db.run("UPDATE orders SET status='releasing' WHERE id=?", o!.id);
        effect("dispatch", `release:${o!.id}`, null, { address: o!.address, items: o!.items.map(({ sku, qty }) => ({ sku, qty })) });
        return "Released. The courier is being booked and the customer will get the tracking number automatically.";
      case "attach_payment":
        db.run("UPDATE evidence SET order_id=? WHERE id=? AND order_id IS NULL", o!.id, a.args.credit_id);
        return "Transfer linked to the order.";
      case "open_dispute":
        db.run("UPDATE orders SET dispute=? WHERE id=?", a.args.reason, o!.id);
        return "Dispute opened. The order is frozen.";
      case "refund": {
        const id = Number(db.run("INSERT INTO refunds (shop_id,order_id,amount,status,ts) VALUES (?,?,?,'sending',?)", c.shopId, o!.id, a.args.amount_minor, now).lastInsertRowid);
        // Card money goes back to the card it came from, never more than that card paid. The rest goes through the bank.
        let left = a.args.amount_minor;
        for (const e of f.credits.filter((x) => CARD_REF.test(String(x.data.account)))) {
          const back = Math.min(left, e.amount! - db.get<{ n: number }>("SELECT COALESCE(SUM(amount),0) n FROM card_refunds WHERE evidence_id=?", e.id)!.n);
          if (back <= 0) continue;
          db.run("INSERT INTO card_refunds VALUES (?,?,?)", id, e.id, back);
          effect("send_refund", `refund:${id}:card:${e.id}`, back, { refundId: id, amount: back, card: e.external_id });
          left -= back;
        }
        if (left > 0) effect("send_refund", `refund:${id}`, left, { refundId: id, amount: left });
        if (received(f) - a.args.amount_minor <= 0) this.#fullyRefunded(o!);
        return `Refund of ${m(a.args.amount_minor)} is on its way.`;
      }
    }
  }

  #fullyRefunded(o: Order) {
    if (o.status === "awaiting_payment") restock(this.#db, o);
    if (!["cancelled", "expired"].includes(o.status)) this.#db.run("UPDATE orders SET status='refunded' WHERE id=?", o.id);
  }
}

/** Questions raised by the shop's own bank check are kept apart from ones a customer's chat led to. */
const asker = (c: ActContext) => (c.actor === "reconciler" ? "bank" : "chat");

function question(a: Action, f: Facts, by: string): string {
  const m = (k: number) => money(k, f.currency);
  switch (a.name) {
    case "refund": return `Refund ${m(a.args.amount_minor)}? ${by === "bank" ? a.args.reason : `The customer's story, not checked: “${a.args.reason}”`}`;
    case "give_discount": { const full = f.order!.items.reduce((s, i) => s + i.price * i.qty, 0); return `Give ${a.args.percent}% off ${f.order!.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}? The price drops from ${m(full)} to ${m(Math.round((full * (100 - a.args.percent)) / 100))}.`; }
    case "attach_payment": return `${m(f.looseCredit!.amount!)} arrived from “${String(JSON.parse(String(f.looseCredit!.data)).sender ?? "unknown sender")}” without a reference. Is it for this ${m(f.order!.total)} order?`;
    default: return a.name;
  }
}
