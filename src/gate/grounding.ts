import type { Kobo } from "../core/types.ts";
import { naira } from "../core/types.ts";
import type { Facts } from "./policy.ts";

/**
 * Checks an outgoing message against the records. This is pattern matching, so it is a safety net
 * for wording, not a proof: goods and money are protected by the policy whatever a message says.
 */
const HEDGED = /\b(not|no|never|until|once|when|if|after|before|as soon as|yet|can't|cannot|waiting|will)\b|n't\b/i;
const PAID = /\b(payment|transfer|money)\b[^.!?\n]{0,30}\b(confirmed|received|verified|successful|landed|arrived)\b|\b(received|confirmed|got|seen)\b[^.!?\n]{0,20}\b(payment|transfer|money)\b/i;
const SENT = /\b(on (its|the|their) way|dispatched|shipped|released|out for delivery)\b/i;
const REFUNDED = /\brefund(ed)?\b[^.!?\n]{0,25}\b(sent|processed|approved|completed|done)\b|\b(have|has been|was|were) refunded\b/i;

const amountsIn = (t: string): Kobo[] =>
  [...t.matchAll(/(?:₦|\bNGN\s?|\bN(?=\d))\s?([\d,]+(?:\.\d{1,2})?)(\s?k\b)?/gi)].map((m) =>
    Math.round(Number(m[1]!.replaceAll(",", "")) * (m[2] ? 1000 : 1) * 100));

export function checkReply(message: string, f: Facts, got: Kobo): string | null {
  const o = f.order;
  // Our own tracking number and payment link may contain ten digits in a row. They are not account numbers.
  const text = [o?.tracking, o?.pay_url].reduce<string>((t, own) => (own ? t.replaceAll(own, " ") : t), message);
  // Account numbers: hedged or not, a customer must never see one that is not ours.
  const ours = new Set([o?.status === "awaiting_payment" ? o.pay_account : null, f.generalAccount]);
  for (const m of text.replace(/(?<=\d)[ -](?=\d)/g, "").matchAll(/(?<!\d)\d{10}(?!\d)/g))
    if (!ours.has(m[0])) return `The account number ${m[0]} does not belong to this order.`;

  const known = new Set<Kobo>([got, ...f.credits.map((c) => c.amount ?? 0), f.refunded, ...f.refunds]);
  for (const p of f.products) for (let q = 1; q <= 10; q++) known.add(p.price * q);
  if (o) {
    for (const i of o.items) known.add(i.price * i.qty);
    known.add(o.items.reduce((s, i) => s + i.price * i.qty, 0));
    known.add(o.total).add(Math.max(0, o.total - got)).add(Math.max(0, got - o.total));
  }
  const quoted = new Set(amountsIn(f.customerText));

  for (const s of text.split(/(?<=[.!?])\s+|\n+/)) {
    const hedged = HEDGED.test(s);
    for (const k of amountsIn(s))
      if (!known.has(k) && !(hedged && quoted.has(k))) return `${naira(k)} does not match any price, total or payment on record.`;
    if (hedged) continue;
    if (PAID.test(s) && (!o || got <= 0)) return "The message says money arrived, but the bank has not confirmed any.";
    if (SENT.test(s) && !(o && ["releasing", "dispatched", "delivered"].includes(o.status))) return "The message says goods went out, but they have not been released.";
    if (REFUNDED.test(s) && f.refunded <= 0) return "The message says a refund was made, but none has been approved.";
  }
  return null;
}
