import { randomBytes } from "node:crypto";
import type { Config } from "../core/config.ts";
import type { Db } from "../core/db.ts";
import { appendEvent } from "../core/events.ts";
import type { Brain } from "../agents/brain.ts";
import type { Gate } from "../gate/gate.ts";
import type { CardPayments } from "../payments/flutterwave.ts";
import type { PaymentProvider } from "../payments/provider.ts";
import { HANDLERS } from "./handlers.ts";
import { assertHeld, claim, fail, finish, HOUSEKEEPING, LEASE_MS, LeaseLost, renew, type Job } from "./queue.ts";

export interface Deps { cfg: Config; db: Db; gate: Gate; brain: Brain; bank: PaymentProvider; card: CardPayments | null; crash?: () => void }

/**
 * What a handler works with. `step` and `tx` write their result to a journal; if the process dies
 * and the job runs again, finished steps return the saved result instead of happening twice.
 */
export class JobContext {
  readonly job: Job; readonly deps: Deps;
  constructor(job: Job, deps: Deps) { this.job = job; this.deps = deps; }

  #saved(name: string): { value: any } | null {
    const r = this.deps.db.get<{ result: string }>("SELECT result FROM steps WHERE job_id=? AND name=?", this.job.id, name);
    return r ? { value: JSON.parse(r.result).v } : null;
  }
  #save(name: string, v: unknown) {
    this.deps.db.run("INSERT INTO steps VALUES (?,?,?)", this.job.id, name, JSON.stringify({ v }));
  }
  /** Slow or outside work: a model call, an HTTP request. */
  async step<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const s = this.#saved(name);
    if (s) return s.value;
    const v = await fn();
    this.deps.db.tx(() => { assertHeld(this.deps.db, this.job); this.#save(name, v); });
    return v;
  }
  /** Changes to our own records. The change and its journal entry commit together or not at all. */
  tx<T>(name: string, fn: () => T): T {
    return this.deps.db.tx(() => {
      assertHeld(this.deps.db, this.job);
      const s = this.#saved(name);
      if (s) return s.value;
      const v = fn();
      this.#save(name, v);
      return v;
    });
  }
  log(type: string, actor: string, data: object, orderId?: string | null) {
    appendEvent(this.deps.db, { shopId: this.job.shop_id, orderId: orderId ?? this.job.payload.orderId ?? null, jobId: this.job.id, type, actor, data });
  }
  /** Lets the demo and the tests kill the worker at an exact, awkward moment. */
  failpoint(name: string) {
    const r = this.deps.db.run("DELETE FROM failpoints WHERE shop_id=? AND name=?", this.job.shop_id, name);
    if (r.changes) (this.deps.crash ?? (() => process.kill(process.pid, "SIGKILL")))();
  }
}

export class Worker {
  readonly id = `w-${process.pid}-${randomBytes(3).toString("hex")}`;
  readonly #deps: Deps; readonly #slots: number; #active = new Set<Promise<void>>(); #sweeps = 0; #stop = false; #beat?: NodeJS.Timeout;
  /** Slots mostly wait for a model or a bank to answer, so one process can hold many. */
  constructor(deps: Deps, slots = deps.cfg.slots) { this.#deps = deps; this.#slots = slots; }

  async run() {
    this.#beat = setInterval(() => renew(this.#deps.db, this.id), LEASE_MS / 4);
    while (!this.#stop) {
      if (this.#active.size >= this.#slots) { await Promise.race(this.#active); continue; }
      const job = claim(this.#deps.db, this.id, this.#sweeps >= this.#slots / 2);
      if (job) {
        const sweep = HOUSEKEEPING.has(job.kind) ? 1 : 0;
        this.#sweeps += sweep;
        const p: Promise<void> = this.#one(job).finally(() => { this.#active.delete(p); this.#sweeps -= sweep; });
        this.#active.add(p);
      } else await new Promise((r) => setTimeout(r, 40));
    }
    await Promise.all(this.#active);
  }
  async stop() { this.#stop = true; await Promise.all(this.#active); clearInterval(this.#beat); }

  async #one(job: Job) {
    const { db } = this.#deps, ctx = new JobContext(job, this.#deps);
    try {
      const h = HANDLERS[job.kind];
      if (!h) throw new Error(`No handler for ${job.kind}`);
      if (job.attempts > 1) ctx.log("job.resumed", "worker", { kind: job.kind, attempt: job.attempts });
      await h(ctx);
      finish(db, job);
    } catch (e) {
      if (e instanceof LeaseLost) return; // Another worker has this job now. Leave it alone.
      const error = (e as Error).message;
      db.tx(() => {
        if (fail(db, job, error) === "stuck") ctx.log("job.stuck", "worker", { kind: job.kind, error });
        else ctx.log("job.retrying", "worker", { kind: job.kind, attempt: job.attempts, error });
      });
    }
  }
}
