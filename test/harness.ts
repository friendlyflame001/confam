import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Brain } from "../src/agents/brain.ts";
import type { Config } from "../src/core/config.ts";
import type { MarketId } from "../src/core/markets.ts";
import type { Approval, Message, Order } from "../src/core/types.ts";
import { makeDeps } from "../src/engine/boot.ts";
import { Worker } from "../src/engine/worker.ts";
import type { Policy } from "../src/gate/policy.ts";
import { startServer, type Running } from "../src/server.ts";
import type { Faults } from "../src/world/world.ts";

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function until<T>(what: string, fn: () => T | Promise<T>, ms = 8000, every = 25): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; ;) {
    const v = await fn();
    if (v) return v as NonNullable<T>;
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${what}`);
    await sleep(every);
  }
}
export interface State { messages: Message[]; order: Order | null; busy: boolean; approvals: Approval[]; events: { id: number; type: string; actor: string; data: any }[]; generalAccount: string; products: { sku: string; stock: number }[] }

/** One shop with a customer and a seller, driven only through the public HTTP API. */
export class Shop {
  readonly #base: string; readonly #db: Running["db"]; patienceMs = 60_000; market: MarketId = "ng"; customer = ""; seller = ""; id = "";
  constructor(r: Running) { this.#base = r.cfg.baseUrl; this.#db = r.db; }
  async open() {
    const s = await this.call("POST", "/api/session", "", { market: this.market });
    this.customer = s.data.customerToken; this.seller = s.data.sellerToken;
    this.id = this.#db.get<{ id: string }>("SELECT id FROM shops WHERE seller_token=?", this.seller)!.id;
    return this;
  }
  async call(method: string, path: string, token: string, body?: object) {
    const r = await fetch(this.#base + path, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, data: (await r.json()) as any };
  }
  state = async (): Promise<State> => (await this.call("GET", "/api/state", this.seller)).data;
  async say(text: string, receipt?: object) {
    await this.call("POST", "/api/messages", this.customer, { text, receipt });
    await until("the agents to finish", async () => !(await this.state()).busy, this.patienceMs);
    return this.state();
  }
  async order(text = "I want 2 adire shirts, deliver to 14 Bode Thomas, Surulere") {
    await this.say(text);
    return until("a payment account", async () => { const o = (await this.state()).order; return o?.pay_account ? o : null; }, 60_000);
  }
  pay = (account: string, amount: number, sender = "Ada Obi") => this.call("POST", "/api/demo/transfer", this.customer, { account, amount, sender });
  status = (want: string, ms?: number) => until(`order to be ${want}`, async () => { const s = await this.state(); return s.order?.status === want ? s : null; }, ms);
  async decide(decision: "approve" | "deny") {
    const a = await until("a question for the seller", async () => (await this.state()).approvals.find((x) => x.status === "pending"));
    return this.call("POST", `/api/approvals/${a.id}`, this.seller, { decision });
  }
}

export interface Lab extends Running { shop(market?: MarketId): Promise<Shop>; shipments(orderId: string): number; refunded(orderId: string): number; stop(): Promise<void> }
/** Server, simulated bank and courier, and an in-process worker whose brain and policy can be swapped. */
export async function lab(o: { brain?: Brain; policy?: Policy; faults?: Faults; cfg?: Partial<Config>; processWorker?: boolean; workerFile?: string } = {}): Promise<Lab> {
  const dataDir = mkdtempSync(join(tmpdir(), "confam-"));
  const r = await startServer({ port: 0, dataDir, reconcileEveryMs: 400, flutterwave: null, ...o.cfg }, { worker: !!o.processWorker, limits: false, ...(o.workerFile ? { workerFile: o.workerFile } : {}), ...(o.faults ? { faults: o.faults } : {}) });
  const deps = o.processWorker ? null : makeDeps(r.cfg, { ...(o.brain ? { brain: o.brain } : {}), ...(o.policy ? { policy: o.policy } : {}) });
  const worker = deps && new Worker(deps);
  const running = worker?.run();
  return {
    ...r, shop: (market = "ng") => { const s = new Shop(r); s.market = market; return s.open(); },
    shipments: (id) => r.world.db.get<{ n: number }>("SELECT COUNT(*) n FROM shipments WHERE order_id=?", id)!.n,
    refunded: (id) => r.world.db.get<{ s: number }>("SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE order_id=?", id)!.s,
    async stop() { await worker?.stop(); await running; await r.close(); await sleep(50); deps?.db.close(); r.db.close(); r.world.db.close(); rmSync(dataDir, { recursive: true, force: true }); },
  };
}
