/**
 * Does adding workers add speed? A rush of shops all order at the same moment, then all pay at the same
 * moment, with 1, 2 and 4 worker processes sharing one queue. Each model answer takes 0.7 to 1.3 seconds,
 * like the hosted models we measured, so workers spend most of their time waiting, as they would for real.
 */
import { cpus } from "node:os";
import { fileURLToPath } from "node:url";
import { lab, until } from "../test/harness.ts";
import { pct, save } from "./report.ts";

const SHOPS = Number(process.argv[2]) || 240, rows = [], problems: string[] = [];
for (const workers of [1, 2, 4]) {
  const L = await lab({ processWorker: true, workerFile: fileURLToPath(new URL("./slow-worker.ts", import.meta.url)), cfg: { workers, reconcileEveryMs: 5000 } });
  const shops = await Promise.all(Array.from({ length: SHOPS }, () => L.shop("us")));
  const n = (sql: string) => L.db.get<{ n: number }>(sql)!.n, t0 = Date.now();
  await Promise.all(shops.map((s) => s.call("POST", "/api/messages", s.customer, { text: "I want 2 indigo shirts, deliver to 48 Bergen St, Brooklyn" })));
  await until("every shop to be ready for payment", () => n("SELECT COUNT(*) n FROM orders WHERE pay_account IS NOT NULL") === SHOPS, 240_000, 50);
  const t1 = Date.now(), orders = L.db.all<{ id: string; shop_id: string; pay_account: string; total: number }>("SELECT id,shop_id,pay_account,total FROM orders");
  await Promise.all(orders.map((o) => shops.find((s) => s.id === o.shop_id)!.pay(o.pay_account, o.total)));
  await until("every parcel to be booked", () => n("SELECT COUNT(*) n FROM orders WHERE status='dispatched'") === SHOPS, 240_000, 50);
  const t2 = Date.now(), waits = L.db.all<{ w: number }>("SELECT MIN(m.ts)-(SELECT MIN(c.ts) FROM messages c WHERE c.shop_id=m.shop_id AND c.role='customer') w FROM messages m WHERE m.role='shop' GROUP BY m.shop_id").map((r) => r.w);
  const twice = orders.filter((o) => L.shipments(o.id) !== 1).length; if (twice) problems.push(`${twice} orders were not shipped exactly once with ${workers} workers`);
  rows.push({ workers, orders: SHOPS, ordersTakenPerMinute: Math.round(SHOPS / ((t1 - t0) / 60_000)), paidOrdersBookedPerMinute: Math.round(SHOPS / ((t2 - t1) / 60_000)), firstReplyMs: { p50: pct(waits, .5), p95: pct(waits, .95) }, shippedExactlyOnce: SHOPS - twice });
  console.log(rows.at(-1)); await L.stop();
}
save("scale", { cores: cpus().length, modelMs: "700 to 1300", rows, problems });
process.exit(problems.length ? 1 : 0);
