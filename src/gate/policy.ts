import type { Evidence, Minor, Order, Product } from "../core/types.ts";
import { money, type Currency } from "../core/types.ts";
import type { Action } from "./actions.ts";
import { checkAddress, checkMessage } from "./grounding.ts";

/**
 * Facts the policy may look at. There is deliberately no field for chat messages, receipts or
 * anything else a customer or a model said, apart from `customerText`, which only the reply check
 * uses and only to decide which amounts may be repeated back.
 */
export interface Facts {
  order: Order | null;
  products: Product[];
  credits: Evidence[];
  refunded: Minor;
  /** Each refund already approved, so it can be quoted back. */
  refunds: Minor[];
  /** An unused seller approval for exactly this action, order and arguments. */
  approval: Evidence | null;
  /** The unattached credit an attach_payment action points at. */
  looseCredit: Evidence | null;
  currency: Currency;
  generalAccount: string;
  customerText: string;
  /** How often this customer has reserved stock in the last day without any money arriving. */
  unpaidHolds?: number;
}
export const MAX_UNPAID_HOLDS = 8;
export type Needs = "bank_credit" | "seller_approval";
export type Verdict =
  | { allow: true; reason: string; cites: number[] }
  | { allow: false; reason: string; needs?: Needs };
export type Policy = (a: Action, f: Facts) => Verdict;

const yes = (reason: string, cites: number[] = []): Verdict => ({ allow: true, reason, cites });
const no = (reason: string, needs?: Needs): Verdict => (needs ? { allow: false, reason, needs } : { allow: false, reason });
export const received = (f: Pick<Facts, "credits" | "refunded">): Minor => f.credits.reduce((s, c) => s + (c.amount ?? 0), 0) - f.refunded;

/** Pure function: same action and facts, same verdict. No model, clock, network or database. */
export const policy: Policy = (a, f) => {
  const o = f.order;
  const got = received(f), m = (k: Minor) => money(k, f.currency);
  switch (a.name) {
    case "reply": {
      const bad = checkMessage(a.args.text, a.args.english, f, got);
      return bad ? no(bad) : yes("Every amount, account number and status in the message matches the records.");
    }
    case "set_cart": {
      if (o && o.status === "awaiting_payment" && got > 0) return no("Money has already arrived for this order, so its items are locked.");
      for (const i of a.args.items) {
        const p = f.products.find((x) => x.sku === i.sku);
        if (!p) return no(`${i.sku} is not in the catalogue.`);
        const held = o?.status === "awaiting_payment" ? (o.items.find((x) => x.sku === i.sku)?.qty ?? 0) : 0;
        if (i.qty > p.stock + held) return no(`Only ${p.stock + held} of ${p.name} left.`);
      }
      if (new Set(a.args.items.map((i) => i.sku)).size !== a.args.items.length) return no("The same item is listed twice.");
      return yes("Items are in the catalogue and in stock.");
    }
    case "set_delivery":
      if (o && ["releasing", "dispatched"].includes(o.status)) return no("The goods have already gone out, so the address is locked.");
      { const bad = checkAddress(a.args.address) ?? (a.args.name ? checkAddress(a.args.name) : null); if (bad) return no(bad); }
      return yes("Address can still change.");
  }

  if (!o) return no("There is no order yet.");
  switch (a.name) {
    case "request_payment":
      if (o.status !== "draft") return no(`The order is ${o.status.replace("_", " ")}, so payment can't be requested again.`);
      if (!o.items.length || o.total <= 0) return no("The cart is empty.");
      if (!o.address) return no("There is no delivery address yet.");
      if ((f.unpaidHolds ?? 0) >= MAX_UNPAID_HOLDS) return no("This customer has reserved stock too many times today without paying, so no more can be held for them until tomorrow.");
      for (const i of o.items)
        if ((f.products.find((p) => p.sku === i.sku)?.stock ?? 0) < i.qty) return no(`${i.name} is no longer in stock in that quantity.`);
      return yes("Cart, address and stock are all in place.");
    case "cancel_order":
      if (!["draft", "awaiting_payment"].includes(o.status)) return no(`The order is ${o.status.replace("_", " ")}, so it can't be cancelled.`);
      if (got > 0) return no("Money has arrived for this order. It needs a refund, not a cancellation.");
      return yes("No money has arrived and nothing has gone out.");
    case "give_discount":
      if (o.status !== "draft") return no("The price is already locked.");
      if (!f.approval) return no("Only the seller can agree a discount.", "seller_approval");
      return yes("The seller approved this exact discount.", [f.approval.id]);
    case "release_goods":
      if (["releasing", "dispatched", "delivered"].includes(o.status)) return no("The goods have already been released once.");
      if (o.status !== "awaiting_payment") return no(`The order is ${o.status.replace("_", " ")}, so there is nothing to release.`);
      if (o.dispute) return no("There is an open dispute on this order.");
      if (got < o.total)
        return no(got > 0 ? `The bank confirms ${m(got)} of ${m(o.total)}.` : "The bank has not confirmed any money for this order.", "bank_credit");
      return yes(`The bank confirms ${m(got)} against a total of ${m(o.total)}.`, f.credits.map((c) => c.id));
    case "attach_payment":
      if (!f.looseCredit) return no("There is no unmatched bank credit with that id.");
      if (o.status !== "awaiting_payment") return no("This order is not waiting for money.");
      if (!f.approval) return no("A transfer without a reference needs the seller to confirm whose it is.", "seller_approval");
      return yes("The seller confirmed this transfer belongs to this order.", [f.looseCredit.id, f.approval.id]);
    case "open_dispute":
      if (["draft", "cancelled", "expired"].includes(o.status)) return no("There is nothing to dispute on this order.");
      if (o.status === "awaiting_payment" && got <= 0) return no("The bank has not confirmed any money for this order, so there is nothing to dispute or refund.");
      if (o.dispute) return no("A dispute is already open.");
      return yes("Opening a dispute only freezes the order.");
    case "refund":
      if (a.args.amount_minor > got) return no(`Only ${m(Math.max(0, got))} of confirmed money is held for this order.`);
      if (o.status === "releasing" && got - a.args.amount_minor < o.total) return no("The goods are being handed to the courier right now, so this has to wait for the booking to finish.");
      if (!f.approval) return no("Only the seller can send money back.", "seller_approval");
      return yes("The seller approved this exact refund.", [f.approval.id, ...f.credits.map((c) => c.id)]);
  }
};
