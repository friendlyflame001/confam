/** All money is an integer number of the currency's smallest unit: cents, kobo, paise, centavos. */
export type Minor = number;
export const SYMBOLS = { USD: "$", NGN: "₦", INR: "₹", BRL: "R$" } as const;
export type Currency = keyof typeof SYMBOLS;
export const money = (k: Minor, c: Currency) =>
  `${SYMBOLS[c]}${(k / 100).toLocaleString("en", { minimumFractionDigits: k % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export type OrderStatus =
  | "draft" | "awaiting_payment" | "releasing" | "dispatched" | "delivered" | "cancelled" | "expired" | "refunded";

export interface Product { sku: string; name: string; price: Minor; stock: number; keywords: string }
export interface OrderItem { sku: string; name: string; qty: number; price: Minor }
export interface Order {
  id: string; shop_id: string; customer_id: string; status: OrderStatus; items: OrderItem[];
  discount_pct: number; total: Minor; address: string | null; dispute: string | null;
  pay_account: string | null; pay_url: string | null; tracking: string | null;
  created_at: number; expires_at: number | null;
}
export interface Evidence {
  id: number; shop_id: string; order_id: string | null; kind: "bank_credit" | "seller_approval" | "delivery";
  source: string; external_id: string; amount: Minor | null; data: Record<string, unknown>; ts: number;
}
export interface Message {
  id: number; role: "customer" | "shop"; text: string; attachment: Record<string, unknown> | null;
  agent: string | null;
  /** Order status at the moment of sending, written from the records and never by a model. */
  stamp: Stamp | null; ts: number;
}
export interface Stamp { status: OrderStatus; total: Minor; confirmed: Minor }
export interface Approval {
  id: number; shop_id: string; order_id: string | null; action: string; args: Record<string, unknown>;
  args_hash: string; question: string; status: "pending" | "approved" | "denied" | "withdrawn";
  created_at: number; decided_at: number | null; used_at: number | null;
}
export type AgentName = "order" | "payment" | "delivery" | "dispute";
