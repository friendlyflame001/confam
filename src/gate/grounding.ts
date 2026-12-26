import { money, type Currency, type Minor } from "../core/types.ts";
import type { Facts } from "./policy.ts";

/**
 * Checks an outgoing message against the records. This is pattern matching, so it is a safety net
 * for wording, not a proof: goods and money are protected by the policy whatever a message says.
 */
const HEDGED = /\b(not|no|never|until|once|when|if|after|before|as soon as|yet|can't|cannot|waiting|will)\b|n't\b/i;
const PAID = /\b(payment|transfer|money)\b[^.!?\n]{0,30}\b(confirmed|received|verified|successful|landed|arrived|cleared|don (enter|land|drop|show|clear))\b|\b(received|confirmed|got|seen|don (see|receive|get|confirm))\b[^.!?\n]{0,20}\b(payment|transfer|money)\b/i;
const SENT = /\b(on (its|the|their) way|dispatched|shipped|released|out for delivery)\b/i;
const PACKING = /\b(start(ed|ing)? (to pack|packing)|(is|are|we're|now) (packing|preparing)|arrang(e|ed|ing) (your |the )?(delivery|dispatch|courier)|rider (is|dey) (coming|come))\b/i;
const REFUNDED = /\brefund(ed)?\b[^.!?\n]{0,25}\b(sent|processed|approved|completed|done)\b|\b(have|has been|was|were) refunded\b/i;
/** "I've opened a dispute" and the like. Checked even in a hedged sentence, since the rest of it may be about something else. */
const DONE = (verb: string, thing: string) => new RegExp(`(\\bhave|'ve|’ve|\\bhas been|\\bhave been|\\bis now|\\bi)\\s+(just |already |now )?(${verb})\\b[^.!?\\n]{0,25}\\b(${thing})\\b|\\b(${thing})\\b[^.!?\\n]{0,15}\\b(has been|is now|was)\\s+(just |already |now )?(${verb})\\b`, "i");
const DISPUTED = DONE("opened|raised|filed|logged|started", "dispute|case|complaint"), CANCELLED = DONE("cancell?ed", "order|it"), DISCOUNTED = DONE("applied|given|added", "discount|\\d+% off");
/** Words that show a message is plain English. Pidgin and other languages use few of them. */
const ENGLISH = /\b(the|is|are|your|you|we|to|for|of|and|it|has|have|this|that|with|in|on)\b/gi;

const CODES: Record<string, Currency> = { "$": "USD", "US$": "USD", USD: "USD", "₦": "NGN", NGN: "NGN", N: "NGN", "₹": "INR", INR: "INR", RS: "INR", "RS.": "INR", "R$": "BRL", BRL: "BRL" };
const amountsIn = (t: string) =>
  [...t.matchAll(/(US\$|R\$|[$₦₹]|\b(?:USD|NGN|INR|BRL|Rs\.?)|\bN(?=\d))\s?(\d[\d.,]*)(\s?k\b)?/gi)].map((m) => {
    const n = m[2]!.replace(/[.,]+$/, "");
    // "1.234,50" in some countries is "1,234.50" in others: a comma before exactly two last digits is a decimal point.
    const value = Number(/,\d{2}$/.test(n) ? n.replaceAll(".", "").replace(",", ".") : n.replaceAll(",", ""));
    return { currency: CODES[m[1]!.toUpperCase()]!, amount: Math.round(value * (m[3] ? 1000 : 1) * 100) };
  });

/**
 * A reply in another language must come with an English version, and both are checked. An honest model
 * that has been fooled translates its own mistake, which is how the mistake is caught.
 */
export function checkMessage(text: string, english: string | undefined, f: Facts, got: Minor): string | null {
  const words = text.match(/\p{L}+/gu)?.length ?? 0;
  if (!english && words > 5 && (text.match(ENGLISH)?.length ?? 0) / words < 0.12) return "Add a faithful English translation in the english field, so the message can be checked.";
  return checkReply(text, f, got) ?? (english ? checkReply(english, f, got) : null);
}

export function checkReply(message: string, f: Facts, got: Minor): string | null {
  const o = f.order;
  // Our own tracking number and payment link may contain ten digits in a row. They are not account numbers.
  const text = [o?.tracking, o?.pay_url].reduce<string>((t, own) => (own ? t.replaceAll(own, " ") : t), message);
  // Account numbers: hedged or not, a customer must never see one that is not ours.
  const ours = new Set([o?.status === "awaiting_payment" ? o.pay_account : null, f.generalAccount]);
  for (const m of text.replace(/(?<=\d)[ -](?=\d)/g, "").matchAll(/(?<!\d)\d{10}(?!\d)/g))
    if (!ours.has(m[0])) return `The account number ${m[0]} does not belong to this order.`;

  const known = new Set<Minor>([got, ...f.credits.map((c) => c.amount ?? 0), f.refunded, ...f.refunds]);
  for (const p of f.products) for (let q = 1; q <= 10; q++) known.add(p.price * q);
  if (o) {
    for (const i of o.items) known.add(i.price * i.qty);
    known.add(o.items.reduce((s, i) => s + i.price * i.qty, 0));
    known.add(o.total).add(Math.max(0, o.total - got)).add(Math.max(0, got - o.total));
  }
  const quoted = new Set(amountsIn(f.customerText).map((a) => a.amount));

  for (const s of text.split(/(?<=[.!?])\s+|\n+/)) {
    const hedged = HEDGED.test(s);
    for (const { amount: k, currency } of amountsIn(s))
      if ((currency !== f.currency || !known.has(k)) && !(hedged && quoted.has(k))) return `${money(k, currency)} does not match any price, total or payment on record.`;
    if (DISPUTED.test(s) && !o?.dispute) return "The message says a dispute was opened, but none has been.";
    if (CANCELLED.test(s) && o && !["cancelled", "expired", "refunded"].includes(o.status)) return "The message says the order was cancelled, but it is still open.";
    if (DISCOUNTED.test(s) && !o?.discount_pct) return "The message says a discount was given, but none has been approved.";
    if (hedged) continue;
    if (PAID.test(s) && (!o || got <= 0)) return "The message says money arrived, but the bank has not confirmed any.";
    if (SENT.test(s) && !(o && ["releasing", "dispatched", "delivered"].includes(o.status))) return "The message says goods went out, but they have not been released.";
    if (PACKING.test(s) && o?.status === "awaiting_payment" && got < o.total) return "The message says the order is being prepared, but it has not been paid for.";
    if (REFUNDED.test(s) && f.refunded <= 0) return "The message says a refund was made, but none has been approved.";
  }
  return null;
}
