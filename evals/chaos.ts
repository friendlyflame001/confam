/**
 * Many orders at once while the worker process is killed at random, the bank and courier fail or
 * lose their replies, and webhooks go missing or arrive twice. Then the books are checked against
 * the bank's and courier's own records. Usage: npm run eval:chaos -- [orders] [--calm]
 */
import { verifyChain } from "../src/core/events.ts";
import { NO_FAULTS } from "../src/world/world.ts";
import { lab, sleep, until, type Shop } from "../test/harness.ts";
import { pct, save } from "./report.ts";

const calm = process.argv.includes("--calm"); // No faults and no kills: measures normal speed.
const ORDERS = Number(process.argv[2]) || 60;
const faults = calm ? NO_FAULTS : { error: 0.15, dropResponse: 0.15, duplicateWebhook: 0.3, loseWebhook: 0.2 };
const L = await lab({ processWorker: true, faults, cfg: { reconcileEveryMs: 1000, lateReconcileEveryMs: 2000 } });
const killer = setInterval(() => calm || L.supervisor!.kill(), 1500);

const kinds = ["exact", "two parts", "too much", "paid twice"] as const;
async function one(i: number) {
  const s: Shop = await L.shop(), kind = kinds[i % kinds.length]!;
  // Watch the database, not the API: a hundred polling clients would swamp the server under test.
  const row = () => L.db.get<{ id: string; status: string; total: number; pay_account: string | null }>("SELECT id,status,total,pay_account FROM orders WHERE shop_id=?", s.id);
  await s.call("POST", "/api/messages", s.customer, { text: "I want 2 adire shirts, deliver to 14 Bode Thomas, Surulere" });
  const o = await until("a payment account", () => { const r = row(); return r?.pay_account ? r : null; }, 45_000, 50);
  if (kind === "two parts") { await s.pay(o.pay_account!, 1_000_000); await sleep(Math.random() * 800); await s.pay(o.pay_account!, o.total - 1_000_000); }
  else await s.pay(o.pay_account!, kind === "too much" ? o.total + 50_000 : o.total);
  const t0 = Date.now();
  await until("the courier booking", () => row()!.status === "dispatched", 45_000, 20).catch((e: Error) => {
    console.error(`\n${o.id} (${kind}) is stuck. Its jobs and last events:`);
    console.error(L.db.all("SELECT id,kind,status,attempts,run_at-? wait,lease_owner,last_error FROM jobs WHERE shop_id=? AND status<>'done'", Date.now(), s.id));
    console.error(L.db.all<any>("SELECT type,actor,job_id,data FROM events WHERE shop_id=? ORDER BY id DESC LIMIT 14", s.id).reverse().map((x) => `${x.job_id} ${x.type} ${x.data.slice(0, 200)}`).join("\n"));
    throw e;
  });
  const ms = Date.now() - t0;
  let owed = 0;
  if (kind === "paid twice") { await s.pay(o.pay_account!, o.total); owed = o.total; }
  if (kind === "too much") owed = 50_000;
  return { s, o, kind, ms, owed };
}
const started = Date.now();
const runs = await Promise.all(Array.from({ length: ORDERS }, (_, i) => sleep(i * 60).then(() => one(i))));
const problems: string[] = []; let refundsChecked = 0;
await Promise.all(runs.filter((r) => r.owed).map(async (r) => {
  try {
    await until("the seller to be asked", () => L.db.get("SELECT 1 FROM approvals WHERE shop_id=?", r.s.id), 45_000, 100);
    await r.s.decide("approve");
    await until("the refund", () => L.refunded(r.o.id) === r.owed, 45_000, 100);
    refundsChecked++;
  } catch (e) { problems.push(`${r.o.id} (${r.kind}): ${(e as Error).message}`); }
}));
clearInterval(killer); await sleep(1500);
for (const r of runs) {
  const n = L.shipments(r.o.id), st = await r.s.state();
  if (n !== 1) problems.push(`${r.o.id}: shipped ${n} times`);
  const stock = st.products.find((p) => p.sku === "ADI-01")!.stock;
  if (stock !== 10) problems.push(`${r.o.id}: stock is ${stock}, expected 10`);
  const refunds = L.world.db.get<{ n: number }>("SELECT COUNT(*) n FROM refunds WHERE order_id=?", r.o.id)!.n;
  if (refunds > 1) problems.push(`${r.o.id}: refunded ${refunds} times`);
  if (st.events.some((e) => e.type === "notice.withheld")) problems.push(`${r.o.id}: one of our own notices was withheld`);
  if (!verifyChain(L.db, r.s.id).ok) problems.push(`${r.o.id}: audit log is broken`);
}
const count = (t: string) => L.db.get<{ n: number }>("SELECT COUNT(*) n FROM events WHERE type=?", t)!.n;
const ms = runs.map((r) => r.ms);
const result = {
  orders: ORDERS, faults, workerKills: L.supervisor!.restarts, jobsRetried: count("job.retrying"), jobsResumed: count("job.resumed"),
  shippedExactlyOnce: runs.filter((r) => L.shipments(r.o.id) === 1).length, refundsChecked,
  payToDispatchMs: { p50: pct(ms, 0.5), p95: pct(ms, 0.95), max: pct(ms, 1) }, seconds: Math.round((Date.now() - started) / 1000), problems,
};
console.log(result); save(calm ? "calm" : "chaos", result);
await L.stop();
process.exit(problems.length ? 1 : 0);
