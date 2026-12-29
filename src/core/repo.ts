import { randomBytes, randomInt } from "node:crypto";
import type { Db } from "./db.ts";
import { MARKETS, SHELF, type Market, type MarketId } from "./markets.ts";
import { money, type Approval, type Evidence, type Message, type Minor, type Order, type Product, type Stamp } from "./types.ts";

type Raw<T, K extends keyof T> = Omit<T, K> & Record<K, string>;
const order = (r: Raw<Order, "items">): Order => ({ ...r, items: JSON.parse(r.items) });

export const TERMINAL = ["cancelled", "expired", "refunded", "delivered"];
export const shortId = (p: string) => `${p}${randomBytes(5).toString("hex")}`;
export const accountNumber = () => String(randomInt(1_000_000_000, 9_999_999_999));

export function getOrder(db: Db, id: string): Order | undefined {
  const r = db.get<Raw<Order, "items">>("SELECT * FROM orders WHERE id=?", id);
  return r && order(r);
}
export function latestOrder(db: Db, shopId: string, customerId: string): Order | undefined {
  const r = db.get<Raw<Order, "items">>(
    "SELECT * FROM orders WHERE shop_id=? AND customer_id=? ORDER BY created_at DESC, rowid DESC LIMIT 1", shopId, customerId);
  return r && order(r);
}
export const listOrders = (db: Db, shopId: string) =>
  db.all<Raw<Order, "items">>("SELECT * FROM orders WHERE shop_id=? ORDER BY created_at DESC, rowid DESC LIMIT 20", shopId).map(order);
export const products = (db: Db, shopId: string) =>
  db.all<Product>("SELECT sku,name,price,stock,keywords FROM products WHERE shop_id=? ORDER BY price DESC", shopId);
export const customer = (db: Db, shopId: string, id: string) =>
  db.get<{ name: string | null; address: string | null }>("SELECT name,address FROM customers WHERE shop_id=? AND id=?", shopId, id)
  ?? { name: null, address: null };

export function evidenceFor(db: Db, orderId: string): Evidence[] {
  return db.all<Raw<Evidence, "data">>("SELECT * FROM evidence WHERE order_id=? ORDER BY id", orderId)
    .map((e) => ({ ...e, data: JSON.parse(e.data) }));
}
export const refundsTotal = (db: Db, orderId: string): Minor =>
  db.get<{ s: number }>("SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE order_id=?", orderId)!.s;

const creditsTotal = (db: Db, orderId: string): Minor =>
  db.get<{ s: number }>("SELECT COALESCE(SUM(amount),0) s FROM evidence WHERE order_id=? AND kind='bank_credit'", orderId)!.s;

export function messages(db: Db, shopId: string, customerId: string, limit = 50): Message[] {
  return db.all<Raw<Message, "attachment" | "stamp">>(
    "SELECT id,role,text,attachment,agent,stamp,ts FROM messages WHERE shop_id=? AND customer_id=? ORDER BY id DESC LIMIT ?",
    shopId, customerId, limit).reverse().map((m) => ({ ...m, attachment: m.attachment ? JSON.parse(m.attachment) : null, stamp: m.stamp ? JSON.parse(m.stamp) : null }));
}
export function say(db: Db, shopId: string, customerId: string, text: string, agent: string, order?: Order) {
  // Free text can mislead in ways no filter catches, so every shop message also carries the true status.
  const o = order ?? latestOrder(db, shopId, customerId);
  const stamp: Stamp | null = o ? { status: o.status, total: o.total, confirmed: creditsTotal(db, o.id) - refundsTotal(db, o.id) } : null;
  db.run("INSERT INTO messages (shop_id,customer_id,role,text,agent,stamp,ts) VALUES (?,?,'shop',?,?,?,?)", shopId, customerId, text, agent, stamp && JSON.stringify(stamp), Date.now());
}
export function approvals(db: Db, shopId: string, status?: string): Approval[] {
  return db.all<Raw<Approval, "args">>(
    "SELECT * FROM approvals WHERE shop_id=? AND (? IS NULL OR status=?) ORDER BY id DESC LIMIT 20", shopId, status ?? null, status ?? null)
    .map((a) => ({ ...a, args: JSON.parse(a.args) }));
}
/** Which shop owns an account number: either one opened for an order, or the shop's general one. */
export const orderOfAccount = (db: Db, account: string): string | null =>
  db.get<{ id: string }>("SELECT order_id id FROM pay_accounts WHERE account=?", account)?.id ?? null;
export const shopOfAccount = (db: Db, account: string): string | null =>
  db.get<{ id: string }>("SELECT o.shop_id id FROM pay_accounts a JOIN orders o ON o.id=a.order_id WHERE a.account=? UNION SELECT id FROM shops WHERE general_account=?", account, account)?.id ?? null;
/** Give reserved stock back. Call only when leaving a state that holds a reservation. */
export function restock(db: Db, o: Order) {
  for (const i of o.items) db.run("UPDATE products SET stock=stock+? WHERE shop_id=? AND sku=?", i.qty, o.shop_id, i.sku);
}

export const marketIdOf = (db: Db, shopId: string) => db.get<{ m: MarketId }>("SELECT market m FROM shops WHERE id=?", shopId)!.m;
export const marketOf = (db: Db, shopId: string): Market => MARKETS[db.get<{ m: MarketId }>("SELECT market m FROM shops WHERE id=?", shopId)!.m];
/** Writes amounts the way this shop's customers see them. */
export const moneyIn = (db: Db, shopId: string) => { const { currency } = marketOf(db, shopId); return (k: Minor) => money(k, currency); };

export function createShop(db: Db, market: MarketId = "us") {
  const m: Market = MARKETS[market];
  const s = {
    id: shortId("shop_"), name: m.shop, customerToken: randomBytes(24).toString("base64url"),
    sellerToken: randomBytes(24).toString("base64url"), generalAccount: accountNumber(),
  };
  db.tx(() => {
    db.run("INSERT INTO shops (id,name,created_at,customer_token,seller_token,general_account,market) VALUES (?,?,?,?,?,?,?)", s.id, s.name, Date.now(), s.customerToken, s.sellerToken, s.generalAccount, market);
    db.run("INSERT INTO customers (shop_id,id) VALUES (?,'c1')", s.id);
    for (const [i, [sku, stock, words]] of SHELF.entries()) {
      const [name, price, extra] = m.goods[i]!;
      db.run("INSERT INTO products VALUES (?,?,?,?,?,?)", s.id, sku, name, price, stock, extra ? `${words},${extra}` : words);
    }
  });
  return s;
}
