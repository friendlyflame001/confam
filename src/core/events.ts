import { createHash } from "node:crypto";
import type { Db } from "./db.ts";

export interface EventRow {
  id: number; shop_id: string; order_id: string | null; job_id: number | null; type: string; actor: string;
  data: string; ts: number; prev_hash: string; hash: string;
}
export interface NewEvent { shopId: string; orderId?: string | null; jobId?: number | null; type: string; actor: string; data?: unknown }

const GENESIS = "0".repeat(64);
const digest = (e: Omit<EventRow, "id" | "hash">) =>
  createHash("sha256")
    .update(JSON.stringify([e.prev_hash, e.shop_id, e.order_id, e.job_id, e.type, e.actor, e.data, e.ts]))
    .digest("hex");

/** Append to the shop's hash-chained audit log. Joins the caller's transaction if there is one. */
export function appendEvent(db: Db, e: NewEvent): number {
  return db.tx(() => {
    const prev = db.get<{ hash: string }>("SELECT hash FROM events WHERE shop_id=? ORDER BY id DESC LIMIT 1", e.shopId);
    const row = {
      shop_id: e.shopId, order_id: e.orderId ?? null, job_id: e.jobId ?? null, type: e.type, actor: e.actor,
      data: JSON.stringify(e.data ?? {}), ts: Date.now(), prev_hash: prev?.hash ?? GENESIS,
    };
    const r = db.run(
      "INSERT INTO events (shop_id,order_id,job_id,type,actor,data,ts,prev_hash,hash) VALUES (?,?,?,?,?,?,?,?,?)",
      row.shop_id, row.order_id, row.job_id, row.type, row.actor, row.data, row.ts, row.prev_hash, digest(row),
    );
    return Number(r.lastInsertRowid);
  });
}

/** Recompute every hash. Any edited, removed or reordered event breaks the chain at that point. */
export function verifyChain(db: Db, shopId: string): { ok: boolean; events: number; brokenAt: number | null } {
  let prev = GENESIS;
  const rows = db.all<EventRow>("SELECT * FROM events WHERE shop_id=? ORDER BY id", shopId);
  for (const { id, hash, ...rest } of rows) {
    if (rest.prev_hash !== prev || digest(rest) !== hash) return { ok: false, events: rows.length, brokenAt: id };
    prev = hash;
  }
  return { ok: true, events: rows.length, brokenAt: null };
}
