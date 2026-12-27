import type { Db } from "../core/db.ts";
import { customer, evidenceFor, getOrder, listOrders, moneyIn, refundsTotal } from "../core/repo.ts";
import type { Approval, Order } from "../core/types.ts";
import { received } from "./policy.ts";

const list = (o: Order) => o.items.map((i) => `${i.qty} × ${i.name}`).join(", ");
const where: Record<Order["status"], string> = { draft: "not paid", awaiting_payment: "not sent", releasing: "being handed to the courier", dispatched: "with the courier", delivered: "delivered, says the courier", cancelled: "cancelled", expired: "expired", refunded: "refunded" };
const ago = (ms: number) => { const m = Math.round(ms / 60_000), h = Math.round(m / 60); return m < 1 ? "just now" : m < 90 ? `${m} min ago` : h < 36 ? `${h} hours ago` : `${Math.round(h / 24)} days ago`; };
const net = (db: Db, id: string) => received({ credits: evidenceFor(db, id).filter((e) => e.kind === "bank_credit"), refunded: refundsTotal(db, id) });

/** What the records say about a question, worked out when the seller looks, so a customer's story never stands alone. */
export function sellerFacts(db: Db, a: Approval): string[] {
  const o = a.order_id ? getOrder(db, a.order_id) : null; if (!o) return [];
  const m = moneyIn(db, o.shop_id), out: string[] = [], pending = (sql: string) => db.get<{ n: number }>(`SELECT COUNT(*) n FROM approvals WHERE order_id=? AND action=? AND id<>? AND ${sql}`, o.id, a.action, a.id)!.n;
  if (a.action === "refund") {
    const amount = Number(a.args.amount_minor), keep = net(db, o.id) - amount, gone = ["releasing", "dispatched", "delivered"].includes(o.status);
    out.push(`This order: ${list(o)}, ${m(o.total)}, ${where[o.status]}.`);
    out.push(gone ? `The goods are not back with you. You would keep ${m(Math.max(0, keep))}.` : `You still have the goods. You would keep ${m(Math.max(0, keep))}.`);
    const others = listOrders(db, o.shop_id).filter((x) => x.customer_id === o.customer_id && x.id !== o.id && ["releasing", "dispatched", "delivered"].includes(x.status));
    if (others.length) out.push(`They have ${others.length} other ${others.length > 1 ? "orders" : "order"}. Latest: ${list(others[0]!)}, ${where[others[0]!.status]}. Check which one they mean.`);
    if (pending("status='pending'")) out.push("Another refund question is open for this order.");
  }
  if (a.action === "attach_payment") {
    const c = db.get<{ ts: number; amount: number }>("SELECT ts,amount FROM evidence WHERE id=?", Number(a.args.credit_id));
    if (c) out.push(`It arrived ${ago(Date.now() - c.ts)}${c.ts < o.created_at ? ", before this order was placed" : ""}.`);
    const rivals = db.all<{ id: string; total: number }>("SELECT id,total FROM orders WHERE shop_id=? AND status='awaiting_payment' AND customer_id<>?", o.shop_id, o.customer_id).filter((x) => c && x.total - net(db, x.id) === c.amount).length;
    if (rivals) out.push(`${rivals === 1 ? "Another customer owes" : `${rivals} other customers owe`} exactly this amount.`);
    const name = customer(db, o.shop_id, o.customer_id).name; if (name) out.push(`This customer's name: ${name}.`);
  }
  const no = pending("status='denied'"); if (no) out.push(`You already said no to this kind of request ${no === 1 ? "once" : `${no} times`}.`);
  return out;
}
