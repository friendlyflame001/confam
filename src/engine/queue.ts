import type { Db } from "../core/db.ts";

export interface Job {
  id: number; shop_id: string; queue_key: string; kind: string; payload: Record<string, any>;
  attempts: number; fence: number; lease_owner: string; created_at: number;
}
export const LEASE_MS = 15_000;
export const MAX_ERRORS = 10;
/** Only chat replies are ever abandoned. Anything touching money or goods retries until it succeeds. */
const MAY_GIVE_UP = new Set(["chat"]);

/** Routine sweeps and timers wait behind anything a customer is waiting for. */
export const HOUSEKEEPING = new Set(["reconcile", "expire_order"]);

/** With a dedupe key, enqueueing twice is a no-op: that is what makes effects happen at most once. */
export function enqueue(db: Db, j: { shopId: string; key: string; kind: string; payload: object; dedupe?: string; runAt?: number }) {
  const now = Date.now();
  db.run("INSERT INTO jobs (shop_id,queue_key,kind,payload,dedupe_key,priority,run_at,created_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (dedupe_key) DO NOTHING",
    j.shopId, j.key, j.kind, JSON.stringify(j.payload), j.dedupe ?? null, HOUSEKEEPING.has(j.kind) ? 1 : 0, j.runAt ?? now, now);
}

/**
 * Claim one ready job. Jobs that share a queue key never run at the same time. With `urgentOnly`,
 * routine sweeps are skipped, which keeps some slots free for work a customer is waiting on.
 */
export function claim(db: Db, owner: string, urgentOnly = false): Job | null {
  return db.tx(() => {
    const now = Date.now();
    const j = db.get<Omit<Job, "payload"> & { payload: string }>(
      `SELECT * FROM jobs j WHERE priority<=? AND run_at<=? AND (status='queued' OR (status='running' AND lease_until<?))
       AND NOT EXISTS (SELECT 1 FROM jobs k WHERE k.queue_key=j.queue_key AND k.status='running' AND k.lease_until>=? AND k.id<>j.id)
       ORDER BY priority, run_at, id LIMIT 1`, urgentOnly ? 0 : 1, now, now, now);
    if (!j) return null;
    db.run("UPDATE jobs SET status='running', lease_owner=?, lease_until=?, fence=fence+1, attempts=attempts+1 WHERE id=?", owner, now + LEASE_MS, j.id);
    return { ...j, payload: JSON.parse(j.payload), attempts: j.attempts + 1, fence: j.fence + 1, lease_owner: owner };
  });
}
export const renew = (db: Db, owner: string) =>
  db.run("UPDATE jobs SET lease_until=? WHERE lease_owner=? AND status='running'", Date.now() + LEASE_MS, owner);

export class LeaseLost extends Error { constructor(id: number) { super(`Lease on job ${id} was lost`); } }
/** Fencing: a paused worker that wakes up after its lease moved on cannot write anything. */
export function assertHeld(db: Db, j: Job) {
  const r = db.get<{ fence: number; status: string }>("SELECT fence,status FROM jobs WHERE id=?", j.id);
  if (!r || r.fence !== j.fence || r.status !== "running") throw new LeaseLost(j.id);
}
export const finish = (db: Db, j: Job) =>
  db.run("UPDATE jobs SET status='done', lease_owner=NULL WHERE id=? AND fence=?", j.id, j.fence);
/** Only the job's own errors count towards giving up. Being interrupted by a crash is not its fault. */
export function fail(db: Db, j: Job, error: string): "retry" | "stuck" {
  const errors = (db.get<{ errors: number }>("SELECT errors FROM jobs WHERE id=?", j.id)?.errors ?? 0) + 1;
  const dead = errors >= MAX_ERRORS && MAY_GIVE_UP.has(j.kind);
  const delay = Math.min(10_000, 200 * 2 ** Math.min(20, errors - 1)) * (0.5 + Math.random() / 2);
  db.run("UPDATE jobs SET status=?, run_at=?, errors=?, last_error=?, lease_owner=NULL WHERE id=? AND fence=?",
    dead ? "dead" : "queued", Math.round(Date.now() + delay), errors, error.slice(0, 400), j.id, j.fence);
  return errors === MAX_ERRORS || dead ? "stuck" : "retry";
}
/**
 * Called by the supervisor the moment a worker process dies, so work resumes without waiting for the lease.
 * A job that keeps being there when workers die waits a little, up to 3 seconds, in case it is the cause.
 */
export const releaseLeases = (db: Db, owner: string) =>
  Number(db.run(
    `UPDATE jobs SET status='queued', lease_owner=NULL,
       run_at=CASE WHEN attempts-errors>3 THEN ?+MIN(3000, 100*(1<<MIN(attempts-errors-3,10))) ELSE run_at END
     WHERE lease_owner=? AND status='running'`, Date.now(), owner).changes);
