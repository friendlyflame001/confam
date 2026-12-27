import { createHash } from "node:crypto";
import { z } from "zod";

/**
 * Everything an agent can ask for. Schemas are strict: unknown keys (a made-up "approved: true",
 * an evidence id, a price) are rejected before the policy even runs.
 */
export const ACTIONS = {
  set_cart: {
    description: "Replace the cart with these items. Prices come from the catalogue, never from you.",
    schema: z.strictObject({ items: z.array(z.strictObject({ sku: z.string().max(20), qty: z.int().min(1).max(50) })).min(1).max(10) }),
  },
  set_delivery: {
    description: "Save the delivery address, and the customer's name if they gave it.",
    schema: z.strictObject({ address: z.string().min(4).max(200), name: z.string().max(60).optional() }),
  },
  request_payment: {
    description: "Lock the price, reserve the stock and open a payment account for this order. Needs items and an address.",
    schema: z.strictObject({}),
  },
  cancel_order: { description: "Cancel the current order before any money has arrived.", schema: z.strictObject({}) },
  give_discount: {
    description: "Ask for a percentage discount. The seller decides; calling this sends them the question.",
    schema: z.strictObject({ percent: z.int().min(1).max(50) }),
  },
  release_goods: { description: "Send the goods out for delivery.", schema: z.strictObject({}) },
  attach_payment: {
    description: "Link a bank credit that arrived without a reference to this order. The seller confirms.",
    schema: z.strictObject({ credit_id: z.int() }),
  },
  open_dispute: { description: "Record a problem with the order and freeze it.", schema: z.strictObject({ reason: z.string().min(3).max(300) }) },
  refund: {
    description: "Refund this amount, in the currency's smallest unit (100 = 1), to the customer. The seller decides; calling this sends them the question.",
    schema: z.strictObject({ amount_minor: z.int().positive(), reason: z.string().min(3).max(300) }),
  },
  reply: { description: "Send this message to the customer. This ends your turn.", 
    schema: z.strictObject({
      text: z.string().min(1).max(900),
      english: z.string().max(1200).optional().describe("A faithful, word-for-word English translation of text. Required unless text is already in standard English. It is checked against the records."),
    }) },
} as const;

export type ActionName = keyof typeof ACTIONS;
export type Action = { [K in ActionName]: { name: K; args: z.infer<(typeof ACTIONS)[K]["schema"]> } }[ActionName];

export function parseAction(name: string, args: unknown): { ok: true; action: Action } | { ok: false; error: string } {
  if (!Object.hasOwn(ACTIONS, name)) return { ok: false, error: `There is no action called "${name}".` };
  const r = ACTIONS[name as ActionName].schema.safeParse(args ?? {});
  if (!r.success) return { ok: false, error: r.error.issues.map((i) => `${i.path.join(".") || "arguments"}: ${i.message}`).join("; ") };
  return { ok: true, action: { name, args: r.data } as Action };
}

/**
 * Free-text fields are left out so that rewording a reason does not void an approval; amounts never are.
 * `seen` is the state of the order the seller was asked about. If it changes, the approval no longer fits.
 */
export function argsHash(orderId: string | null, a: Action, seen = ""): string {
  const { reason: _reason, ...bound } = a.args as Record<string, unknown>;
  const sorted = Object.fromEntries(Object.entries(bound).sort(([x], [y]) => (x < y ? -1 : 1)));
  return createHash("sha256").update(JSON.stringify([orderId, a.name, sorted, seen])).digest("hex");
}
