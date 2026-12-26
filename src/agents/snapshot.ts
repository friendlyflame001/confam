import type { Db } from "../core/db.ts";
import { approvals, customer, evidenceFor, latestOrder, listOrders, marketOf, products, refundsTotal } from "../core/repo.ts";
import type { Currency, Evidence, Minor, Order } from "../core/types.ts";
import { received } from "../gate/policy.ts";

/** The working memory an agent sees: current records, not its own recollection of them. */
export interface Snapshot {
  shop: string;
  currency: Currency;
  catalogue: { sku: string; name: string; price: Minor; stock: number; keywords: string }[];
  customer: { name: string | null; address: string | null; pastOrders: number };
  order: Order | null;
  received: Minor;
  balance: Minor;
  withSeller: string[];
  looseCredits: { id: number; amount: Minor }[];
}
export function snapshot(db: Db, shopId: string, customerId: string): Snapshot {
  const order = latestOrder(db, shopId, customerId) ?? null;
  const got = order ? received({ credits: evidenceFor(db, order.id).filter((e) => e.kind === "bank_credit"), refunded: refundsTotal(db, order.id) }) : 0;
  return {
    shop: db.get<{ name: string }>("SELECT name FROM shops WHERE id=?", shopId)!.name, currency: marketOf(db, shopId).currency,
    catalogue: products(db, shopId),
    customer: { ...customer(db, shopId, customerId), pastOrders: listOrders(db, shopId).filter((o) => o.customer_id === customerId && o.status === "delivered").length },
    order, received: got, balance: order ? Math.max(0, order.total - got) : 0,
    withSeller: approvals(db, shopId, "pending").filter((a) => a.order_id === order?.id).map((a) => a.action),
    looseCredits: db.all<Pick<Evidence, "id"> & { amount: number }>("SELECT id,amount FROM evidence WHERE shop_id=? AND kind='bank_credit' AND order_id IS NULL", shopId),
  };
}
