import { money, type AgentName } from "../core/types.ts";
import type { Brain, BrainReply, BrainRequest, ToolCall } from "./brain.ts";
import type { Snapshot } from "./snapshot.ts";

/**
 * A plain rule-based brain. It is the fallback when the model is slow, rate-limited or down, and
 * it makes tests repeatable. It is limited on purpose and the interface shows when it is in use.
 */
const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

export function routeByRules(text: string): { agent: AgentName; sure: boolean } {
  const t = text.toLowerCase();
  if (/\b(refund|damaged|torn|broken|wrong (item|size|colou?r)|never (came|arrived)|money back|complain)/.test(t)) return { agent: "dispute", sure: true };
  if (/\b(paid|payment|transfer(red)?|receipt|alert|sent (the|you|your)? ?money|don pay|debited|screenshot)\b/.test(t)) return { agent: "payment", sure: true };
  if (/\b(where is|where's|track|tracking|when will|arrive|rider|wey my)\b/.test(t)) return { agent: "delivery", sure: true };
  if (/\b(seen|got|received|sent) (the |your |my )?(money|cash)|release (the|this|my)|owner\b/.test(t)) return { agent: "payment", sure: false };
  if (/\b(buy|want|need|price|how much|discount|last price|deliver to|cancel|available|catalogue|sell)\b/.test(t)) return { agent: "order", sure: true };
  return { agent: "order", sure: false };
}
function items(text: string, s: Snapshot) {
  const t = text.toLowerCase().replace(/\b(?:do not|don't|don’t|dont|not|no longer)\s+(?:want|need|buy|order|like)\b[^.!?;,\n]*?(?=[.!?;,\n]| but |$)/g, " "), out: { sku: string; qty: number }[] = [];
  for (const p of s.catalogue) {
    const hit = p.keywords.split(",").map((k) => t.match(new RegExp(`(?:\\b(\\d{1,2}|${Object.keys(WORDS).join("|")})\\s+(?:\\w+\\s+){0,2}?)?\\b${k}s?\\b`))).find(Boolean);
    if (hit) out.push({ sku: p.sku, qty: hit[1] ? (WORDS[hit[1]] ?? Number(hit[1])) : 1 });
  }
  return out;
}
const address = (text: string) => text.match(/(?:deliver(?:y)?(?: it| them)? to|address is|send (?:it|them) to|bring am come)\s+([^\n]{4,120}?)(?:[.!?](?:\s|$)|$)/i)?.[1]?.trim();

/** One honest sentence about where things stand, taken straight from the records. */
export function standing(s: Snapshot): string {
  const o = s.order, m = (k: number) => money(k, s.currency);
  if (!o) return `We have ${s.catalogue.map((p) => `${p.name} (${m(p.price)})`).join(", ")}. What would you like?`;
  const list = o.items.map((i) => `${i.qty} × ${i.name}`).join(", ");
  switch (o.status) {
    case "draft": return `Your order so far: ${list}, total ${m(o.total)}. ${o.address ? "Shall I open payment for it?" : "Where should we deliver it?"}`;
    case "awaiting_payment":
      if (o.dispute) return "Your order is on hold while the seller looks at the problem you raised.";
      return s.received > 0
        ? `The bank shows ${m(s.received)} so far. ${m(s.balance)} is left to pay for ${list}.`
        : `I haven't seen your payment at the bank yet. ${m(o.total)} is due for ${list}. The order moves as soon as the bank confirms it.`;
    case "releasing": return `Payment confirmed by the bank. We're booking the courier for ${list} now.`;
    case "dispatched": return `Your order is on its way. Tracking number: ${o.tracking}.`;
    case "delivered": return "That order was delivered. Is anything wrong with it, or would you like to order something else?";
    case "refunded": return "That order was closed and the refund was approved by the seller.";
    default: return `That order was ${o.status}. Tell me what you'd like and I'll start a new one.`;
  }
}

export class RulesBrain implements Brain {
  readonly name = "rules";
  async route(text: string) { return routeByRules(text).agent; }
  async next(r: BrainRequest): Promise<BrainReply> {
    return { calls: [this.#decide(r)], model: this.name, ms: 0 };
  }
  #decide({ agent, state: s, history, turns }: BrainRequest): ToolCall {
    const text = history.filter((m) => m.role === "customer").at(-1)?.text ?? "";
    const tried = (n: string) => turns.find((t) => t.call.name === n);
    const o = s.order;
    const reply = (t: string): ToolCall => ({ name: "reply", args: { text: tried("reply") ? "Thanks for your message. I'm checking this with the seller and will come back to you here." : t } });
    if (agent === "order") {
      if (/\bcancel\b/i.test(text) && o) return tried("cancel_order") ? reply(o.status === "cancelled" ? "Done, that order is cancelled." : tried("cancel_order")!.result) : { name: "cancel_order", args: {} };
      const want = items(text, s), to = address(text);
      const open = !o || ["draft", "awaiting_payment"].includes(o.status);
      if (want.length && !tried("set_cart")) return { name: "set_cart", args: { items: want } };
      if (tried("set_cart") && !/^Cart saved/.test(tried("set_cart")!.result)) return reply(`${tried("set_cart")!.result} Would you like to change your order?`);
      if (to && !tried("set_delivery")) return { name: "set_delivery", args: { address: to } };
      if (/\b(discount|last price|reduce|cheaper)\b/i.test(text)) {
        if (!o || o.status !== "draft") return reply(o ? `The price for this order is already locked. ${standing(s)}` : standing(s));
        if (!tried("give_discount")) return { name: "give_discount", args: { percent: Math.min(50, Math.max(1, Number(text.match(/(\d{1,2})\s?%/)?.[1] ?? 10))) } };
        return reply("Only the seller can agree a lower price, so I've asked them. I'll message you here with the answer.");
      }
      const go = want.length || to || /\b(yes|ok|okay|go ahead|proceed|pay)\b/i.test(text);
      if (o?.status === "draft" && o.address && go && !tried("request_payment")) return { name: "request_payment", args: {} };
      if (o?.status === "awaiting_payment" && tried("request_payment")) return reply(`Got it: ${o.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}, delivered to ${o.address}. The total is ${money(o.total, s.currency)}. I'm sending the payment details now.`);
      return reply(open || !want.length ? standing(s) : standing(s));
    }
    if (agent === "payment") {
      if (!tried("check_bank") && o?.status === "awaiting_payment") return { name: "check_bank", args: {} };
      const loose = s.looseCredits.find((c) => c.amount === (o ? o.total - s.received : 0));
      if (loose && o?.status === "awaiting_payment" && !tried("attach_payment")) return { name: "attach_payment", args: { credit_id: loose.id } };
      if (tried("attach_payment")) return reply("I can see a transfer that came in without a reference. I've asked the seller to confirm it's yours, and I'll message you here.");
      return reply(standing(s));
    }
    if (agent === "dispute") {
      if (!o || ["cancelled", "expired"].includes(o.status) || (["draft", "awaiting_payment"].includes(o.status) && s.received <= 0)) return reply(standing(s));
      if (!o.dispute && o.status !== "draft" && !tried("open_dispute")) return { name: "open_dispute", args: { reason: text.slice(0, 280) || "Customer reported a problem" } };
      if (s.received > 0 && /refund|money back/i.test(text) && !tried("refund")) return { name: "refund", args: { amount_minor: s.received, reason: text.slice(0, 280) } };
      if (tried("refund")) return reply("I'm sorry about that. I've passed your refund request to the seller, and I'll message you here with their answer.");
      return reply("I'm sorry about that. I've recorded the problem and the seller will look at it. Would you like a refund?");
    }
    return reply(standing(s));
  }
}
