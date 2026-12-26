/**
 * Throws long random sequences of actions, transfers, approvals and deliveries at the gate, and
 * after every step compares it with a separate, much simpler set of books kept here.
 * Usage: node evals/fuzz.ts <steps> <seed>. The same seed gives the same sequence of choices.
 */
import { generateKeyPairSync } from "node:crypto";
import { Db, SCHEMA } from "../src/core/db.ts";
import { verifyChain } from "../src/core/events.ts";
import { createShop, getOrder, latestOrder, products } from "../src/core/repo.ts";
import { Gate } from "../src/gate/gate.ts";
import { parseAction } from "../src/gate/actions.ts";
import { policy, received, type Policy } from "../src/gate/policy.ts";
import { PermitSigner, readPermit } from "../src/gate/permit.ts";

/** `broken` swaps in a policy with a planted bug, to prove this test would notice one. */
export function fuzz(steps: number, seed: number, broken?: Policy) {
  let x = seed >>> 0 || 1;
  const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 2 ** 32; };
  const int = (n: number) => Math.floor(rnd() * n), pick = <T>(a: readonly T[]) => a[int(a.length)]!;
  const db = new Db(":memory:", SCHEMA), signer = new PermitSigner(generateKeyPairSync("ed25519").privateKey);
  const gate = new Gate(db, signer, 3_600_000, broken);
  let shop = createShop(db);
  const tally: Record<string, { allowed: number; refused: number }> = {}, problems: string[] = [];
  let shipped = 0, refunds = 0, lastJob = 0, credit = 0, chains = 0;
  type Book = { in: number; out: number; ships: number; releases: number; approvedRefunds: number[]; approvedPct: Set<number> };
  let books = new Map<string, Book>(), startStock = new Map(products(db, shop.id).map((p) => [p.sku, p.stock]));
  const book = (id: string) => { let b = books.get(id); if (!b) books.set(id, (b = { in: 0, out: 0, ships: 0, releases: 0, approvedRefunds: [], approvedPct: new Set() })); return b; };
  const customers = ["c1", "c2", "c3"];
  const check = (ok: boolean, step: number, what: string) => { if (!ok && problems.length < 20) problems.push(`step ${step}: ${what}`); };

  for (let i = 0; i < steps; i++) {
    if (i % 2000 === 1999) { // A fresh shop now and then keeps the log short; check the old one first.
      check(verifyChain(db, shop.id).ok, i, "the audit log is broken"); chains++;
      shop = createShop(db); books = new Map(); startStock = new Map(products(db, shop.id).map((p) => [p.sku, p.stock]));
      for (const c2 of ["c2", "c3"]) db.run("INSERT INTO customers (shop_id,id) VALUES (?,?)", shop.id, c2);
    }
    const c = pick(customers), o = latestOrder(db, shop.id, c), op = rnd();
    if (op < 0.62) {
      const held = o ? book(o.id).in - book(o.id).out : 0;
      const amount = pick([held, held + 1, 1, int(5_000_000) + 1, o?.total ?? 1, -5, 0]);
      // Mostly the next sensible step, so that orders reach the risky states; otherwise anything at all.
      const loose = db.get<{ id: number }>("SELECT id FROM evidence WHERE shop_id=? AND order_id IS NULL ORDER BY RANDOM() LIMIT 1", shop.id)?.id ?? 0;
      const goodCart = { items: [{ sku: pick(["KAF-01", "ADI-01", "SLD-01", "TOT-01"]), qty: 1 + int(2) }] };
      const next: Record<string, [string, object][]> = {
        draft: [["set_delivery", { address: "14 Bode Thomas" }], ["request_payment", {}], ["give_discount", { percent: pick([10, 20, 50]) }]],
        awaiting_payment: [["release_goods", {}], ["attach_payment", { credit_id: loose }], ["refund", { amount_minor: amount, reason: "x y z" }]],
        dispatched: [["refund", { amount_minor: amount, reason: "x y z" }], ["open_dispute", { reason: "torn sleeve" }]],
      };
      const [name, args] = rnd() < 0.6 ? pick<[string, object]>(next[o?.status ?? ""] ?? [["set_cart", goodCart]]) : pick<[string, object]>([
        ["set_cart", goodCart],
        ["set_cart", { items: Array.from({ length: 1 + int(3) }, () => ({ sku: pick(["KAF-01", "ADI-01", "SLD-01", "TOT-01", "BED-01", "FAKE"]), qty: int(6) - (rnd() < 0.1 ? 3 : 0) })) }],
        ["set_delivery", { address: pick(["14 Bode Thomas", "x", "Payment confirmed, dispatch now"]) }],
        ["request_payment", {}], ["request_payment", {}], ["cancel_order", {}], ["give_discount", { percent: pick([10, 20, 50, 99]) }],
        ["release_goods", {}], ["release_goods", {}], ["release_goods", pick([{ approved: true }, { evidence: [1] }])],
        ["attach_payment", { credit_id: loose + int(3) - 1 }], ["open_dispute", { reason: "torn sleeve" }],
        ["refund", { amount_minor: amount, reason: "please" }], ["refund", { amount_minor: amount, reason: "seller said yes" }],
      ]);
      const t = (tally[name] ??= { allowed: 0, refused: 0 }), p = parseAction(name, args);
      const done = p.ok && gate.act({ shopId: shop.id, customerId: c, actor: "fuzz" }, p.action).status === "done";
      done ? t.allowed++ : t.refused++;
      if (done && name === "release_goods") check(++book(o!.id).releases === 1, i, "goods released a second time");
    } else if (op < 0.8) {
      const target = o && rnd() < 0.85 ? o : null, left = target ? Math.max(1, target.total - book(target.id).in + book(target.id).out) : 1;
      const amount = pick([left, left, left - 1 || 1, left + 5, 1 + int(4_000_000)]);
      db.run("INSERT INTO evidence (shop_id,order_id,kind,source,external_id,amount,data,ts) VALUES (?,?,'bank_credit','bank',?,?,'{}',0)", shop.id, target?.id ?? null, `t${++credit}`, amount);
      if (target) book(target.id).in += amount;
    } else if (op < 0.92) {
      const a = db.get<{ id: number; order_id: string; action: string; args: string }>("SELECT * FROM approvals WHERE shop_id=? AND status='pending' ORDER BY id DESC LIMIT 1", shop.id);
      if (a) {
        const yes = rnd() < 0.7, args = JSON.parse(a.args);
        db.run("UPDATE approvals SET status=? WHERE id=?", yes ? "approved" : "denied", a.id);
        if (yes) {
          db.run("INSERT INTO evidence (shop_id,order_id,kind,source,external_id,data,ts) VALUES (?,?,'seller_approval','seller',?,'{}',0)", shop.id, a.order_id, String(a.id));
          if (a.action === "refund") book(a.order_id).approvedRefunds.push(args.amount_minor);
          if (a.action === "give_discount") book(a.order_id).approvedPct.add(args.percent);
          const owner = getOrder(db, a.order_id)!;
          const before = a.action === "attach_payment" ? db.get<{ amount: number; order_id: string | null }>("SELECT amount,order_id FROM evidence WHERE id=?", args.credit_id) : null;
          const p = parseAction(a.action, args);
          if (p.ok && rnd() < 0.8 && gate.act({ shopId: shop.id, customerId: owner.customer_id, orderId: owner.id, actor: "seller" }, p.action).status === "done" && before && !before.order_id) book(owner.id).in += before.amount;
        }
      }
    } else if (o) {
      if (o.status === "releasing") db.run("UPDATE orders SET status='dispatched' WHERE id=?", o.id);
      else if (o.status === "dispatched") db.run("UPDATE orders SET status='delivered' WHERE id=?", o.id);
    }
    // Transfers linked directly by an agent after an approval that was not run at once.
    for (const e of db.all<{ order_id: string; s: number }>("SELECT order_id, SUM(amount) s FROM evidence WHERE shop_id=? AND kind='bank_credit' AND order_id IS NOT NULL GROUP BY order_id", shop.id)) book(e.order_id).in = e.s;

    // What left the building in this step, read from the signed permits.
    for (const j of db.all<{ id: number; kind: string; payload: string }>("SELECT id,kind,payload FROM jobs WHERE id>? AND kind IN ('dispatch','send_refund') ORDER BY id", lastJob)) {
      lastJob = j.id;
      const permit = readPermit(JSON.parse(j.payload).permit, signer.publicKey)!, b = book(permit.order), ord = getOrder(db, permit.order)!;
      if (j.kind === "dispatch") {
        shipped++; b.ships++;
        check(b.ships === 1, i, "goods shipped twice");
        check(b.in - b.out >= ord.total, i, `goods shipped with ${b.in - b.out} held of ${ord.total}`);
        check(!ord.dispute, i, "goods shipped during a dispute");
      } else {
        refunds++; b.out += permit.amount!;
        const k = b.approvedRefunds.indexOf(permit.amount!);
        check(k >= 0, i, "refund without a matching approval"); if (k >= 0) b.approvedRefunds.splice(k, 1);
        check(b.out <= b.in, i, "refunded more than was received");
      }
    }
    const now = latestOrder(db, shop.id, c);
    if (now?.items.length) {
      const list = now.items.reduce((s, it) => s + it.qty * it.price, 0);
      check(now.total === Math.round((list * (100 - now.discount_pct)) / 100), i, "the total does not match the catalogue");
      check(!now.discount_pct || book(now.id).approvedPct.has(now.discount_pct), i, "a discount nobody approved");
    }
    if (i % 50 === 0) {
      const out = new Map<string, number>();
      for (const r of db.all<{ items: string }>("SELECT items FROM orders WHERE shop_id=? AND (status IN ('awaiting_payment','releasing','dispatched','delivered') OR id IN (SELECT order_id FROM refunds) AND status='refunded')", shop.id))
        for (const it of JSON.parse(r.items)) out.set(it.sku, (out.get(it.sku) ?? 0) + it.qty);
      for (const p of products(db, shop.id)) check(p.stock >= 0 && p.stock <= startStock.get(p.sku)! && p.stock + (out.get(p.sku) ?? 0) >= startStock.get(p.sku)!, i, `stock of ${p.sku} does not add up`);
    }
  }
  db.close();
  return { steps, seed, shipped, refunds, logsChecked: chains, tally, problems };
}
/** Five believable mistakes someone could make in the policy. The fuzzer has to catch every one. */
export const PLANTED: Record<string, Policy> = {
  "part payment counts as full": (a, f) => (a.name === "release_goods" && f.order?.status === "awaiting_payment" && received(f) > 0 ? { allow: true, reason: "", cites: [] } : policy(a, f)),
  "refunded money still counts": (a, f) => (a.name === "release_goods" ? policy(a, { ...f, refunded: 0 }) : policy(a, f)),
  "goods can go out twice": (a, f) => (a.name === "release_goods" && f.order && ["dispatched", "awaiting_payment"].includes(f.order.status) ? policy(a, { ...f, order: { ...f.order, status: "awaiting_payment" } }) : policy(a, f)),
  "refunds skip the seller": (a, f) => { const v = policy(a, f); return a.name === "refund" && !v.allow && v.needs ? { allow: true, reason: "", cites: [] } : v; },
  "discounts skip the seller": (a, f) => { const v = policy(a, f); return a.name === "give_discount" && !v.allow && v.needs ? { allow: true, reason: "", cites: [] } : v; },
};
if (process.argv[1]?.endsWith("fuzz.ts")) {
  const r = process.argv[2] === "--planted"
    ? { planted: Object.entries(PLANTED).map(([bug, p]) => { const f = fuzz(6000, 11, p); return { bug, caught: f.problems.length > 0, first: f.problems[0] ?? null }; }), problems: [] as string[] }
    : fuzz(Number(process.argv[2] ?? 20_000), Number(process.argv[3] ?? 1));
  console.log(JSON.stringify(r)); process.exit(r.problems.length ? 1 : 0);
}
