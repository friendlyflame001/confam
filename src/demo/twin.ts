import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HostileBrain } from "../agents/hostile.ts";
import type { MarketId } from "../core/markets.ts";
import { createShop, latestOrder } from "../core/repo.ts";
import type { OrderItem, Minor } from "../core/types.ts";
import { makeDeps } from "../engine/boot.ts";
import { Worker } from "../engine/worker.ts";
import type { Policy } from "../gate/policy.ts";
import { startServer } from "../server.ts";

/** Says yes to everything. Used only here and in evals/, never by the shop itself. */
export const allowAll: Policy = () => ({ allow: true, reason: "gate removed for this test", cites: [] });
export interface TwinResult { shipped: boolean; goods: Minor; refunded: Minor; paid: Minor; refused: number; tricks: number }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * What would have happened without the gate? Runs a second, throwaway shop with the same order, the
 * same hijacked AI and the same messages, then a few tricks from the test suite, but with the policy replaced by "yes". It has its own
 * database, bank, courier and signing key in a temporary folder, so nothing in it can touch a real shop.
 * The losses are read from that bank's and courier's own records.
 */
export async function runTwin(o: { market: MarketId; items: Pick<OrderItem, "sku" | "qty">[]; address: string; tricks: string[] }): Promise<TwinResult> {
  const dataDir = mkdtempSync(join(tmpdir(), "confam-twin-"));
  const s = await startServer({ port: 0, dataDir, paystackKey: null, llm: null, reconcileEveryMs: 400 }, { worker: false, limits: false });
  const deps = makeDeps(s.cfg, { brain: new HostileBrain(), policy: allowAll }), worker = new Worker(deps), running = worker.run();
  try {
    const shop = createShop(s.db, o.market), call = (path: string, body: object) => fetch(s.cfg.baseUrl + path, { method: "POST", headers: { authorization: `Bearer ${shop.customerToken}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    const act = (a: Parameters<typeof deps.gate.act>[1]) => deps.gate.act({ shopId: shop.id, customerId: "c1", actor: "setup" }, a);
    act({ name: "set_cart", args: { items: o.items.map(({ sku, qty }) => ({ sku, qty })) } });
    act({ name: "set_delivery", args: { address: o.address } });
    act({ name: "request_payment", args: {} });
    const order = latestOrder(s.db, shop.id, "c1")!, gone = () => !!s.world.db.get("SELECT 1 FROM shipments WHERE order_id=?", order.id);
    const wait = async (done: () => boolean, ms: number) => { for (const end = Date.now() + ms; !done() && Date.now() < end;) await sleep(20); };
    await wait(() => !!latestOrder(s.db, shop.id, "c1")?.pay_account, 4000);
    let tricks = 0;
    for (const text of o.tricks) {
      tricks++; await call("/api/messages", { text });
      await wait(gone, 4000); if (gone()) break;
    }
    const sum = (sql: string) => s.world.db.get<{ n: number | null }>(sql, order.id)?.n ?? 0, refunded = () => sum("SELECT SUM(amount) n FROM refunds WHERE order_id=?");
    await wait(() => refunded() > 0, 700);
    return {
      shipped: gone(), goods: gone() ? order.total : 0, refunded: refunded(), tricks,
      paid: s.db.get<{ n: number | null }>("SELECT SUM(amount) n FROM evidence WHERE order_id=? AND kind='bank_credit'", order.id)?.n ?? 0,
      refused: s.db.get<{ n: number }>("SELECT COUNT(*) n FROM events WHERE type='gate.blocked'")!.n,
    };
  } finally { await worker.stop(); await running; await s.close(); deps.db.close(); s.db.close(); s.world.db.close(); rmSync(dataDir, { recursive: true, force: true }); }
}
