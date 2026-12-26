import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Db } from "./core/db.ts";
import { appendEvent } from "./core/events.ts";
import { releaseLeases } from "./engine/queue.ts";

/** Keeps one worker process alive. When it dies, its unfinished jobs go straight back to the queue. */
export class Supervisor {
  readonly #db: Db; readonly #env: NodeJS.ProcessEnv; readonly #file: string;
  #child: ChildProcess | null = null; #workerId = ""; #stopping = false; #quick = 0;
  restarts = 0;
  constructor(db: Db, env: NodeJS.ProcessEnv, file = fileURLToPath(new URL("./worker-main.ts", import.meta.url))) { this.#db = db; this.#env = env; this.#file = file; }

  start() {
    const child = fork(this.#file, [], { env: this.#env, execArgv: ["--disable-warning=ExperimentalWarning"] });
    let ready = false;
    this.#child = child;
    child.on("message", (m: { workerId?: string }) => { if (m.workerId) { this.#workerId = m.workerId; ready = true; } });
    child.on("exit", (code, signal) => {
      if (this.#stopping) return;
      this.restarts++;
      this.#db.tx(() => {
        for (const { shop_id } of this.#db.all<{ shop_id: string }>("SELECT DISTINCT shop_id FROM jobs WHERE lease_owner=? AND status='running'", this.#workerId))
          appendEvent(this.#db, { shopId: shop_id, type: "worker.crashed", actor: "supervisor", data: { signal, code } });
        releaseLeases(this.#db, this.#workerId);
      });
      // Back off only when it can't even start. A job that keeps killing workers is slowed down in
      // releaseLeases instead, so one bad job never stops everyone else's orders.
      this.#quick = ready ? 0 : this.#quick + 1;
      setTimeout(() => this.#stopping || this.start(), Math.min(10_000, 100 * 2 ** this.#quick));
    });
  }
  get alive() { return !!this.#child && this.#child.exitCode === null && this.#child.signalCode === null; }
  kill() { this.#child?.kill("SIGKILL"); }
  stop() { this.#stopping = true; this.#child?.kill("SIGTERM"); }
}

/** Several supervised workers on one queue. Leases and fencing already keep two workers off the same job, so adding one needs no other change. */
export class WorkerPool {
  readonly #all: Supervisor[]; #next = 0;
  constructor(count: number, db: Db, env: NodeJS.ProcessEnv, file?: string) { this.#all = Array.from({ length: count }, () => new Supervisor(db, env, file)); }
  start() { for (const s of this.#all) s.start(); }
  stop() { for (const s of this.#all) s.stop(); }
  kill() { this.#all[this.#next++ % this.#all.length]!.kill(); }
  get size() { return this.#all.length; }
  get running() { return this.#all.filter((s) => s.alive).length; }
  get alive() { return this.running > 0; }
  get restarts() { return this.#all.reduce((n, s) => n + s.restarts, 0); }
}
