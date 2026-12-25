import type { KeyObject } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { Config } from "../core/config.ts";
import { Db } from "../core/db.ts";
import { accountNumber, shortId } from "../core/repo.ts";
import { readPermit } from "../gate/permit.ts";
import { hmac512, type Credit } from "../payments/provider.ts";

/**
 * Stand-ins for a bank and a courier. They keep their own database and are reached only over HTTP,
 * so their records are independent ground truth: tests ask the courier what really went out.
 */
export interface Faults { error: number; dropResponse: number; duplicateWebhook: number; loseWebhook: number }
export const NO_FAULTS: Faults = { error: 0, dropResponse: 0, duplicateWebhook: 0, loseWebhook: 0 };
const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (account TEXT PRIMARY KEY, ref TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS transfers (id TEXT PRIMARY KEY, account TEXT NOT NULL, amount INTEGER NOT NULL, sender TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS transfers_by_account ON transfers (account);
CREATE TABLE IF NOT EXISTS refunds (idem TEXT PRIMARY KEY, order_id TEXT NOT NULL, amount INTEGER NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS shipments (id TEXT PRIMARY KEY, idem TEXT UNIQUE NOT NULL, order_id TEXT NOT NULL, status TEXT NOT NULL, ts INTEGER NOT NULL);`;

export class World {
  readonly db: Db; readonly #cfg: Config; readonly #gateKey: KeyObject;
  faults: Faults;
  refusedPermits = 0;
  constructor(cfg: Config, gateKey: KeyObject, faults: Faults = NO_FAULTS) {
    this.db = new Db(join(cfg.dataDir, "world.db"), SCHEMA);
    this.#cfg = cfg; this.#gateKey = gateKey; this.faults = faults;
  }

  /** A customer moves real (simulated) money. */
  transfer(account: string, amount: number, sender: string): string {
    const id = shortId("trf_");
    this.db.run("INSERT INTO transfers VALUES (?,?,?,?,?)", id, account, amount, sender, Date.now());
    if (Math.random() >= this.faults.loseWebhook) {
      void this.#webhook("bank", { id, account });
      if (Math.random() < this.faults.duplicateWebhook) void this.#webhook("bank", { id, account });
    }
    return id;
  }
  deliver(shipmentId: string): boolean {
    const r = this.db.run("UPDATE shipments SET status='delivered' WHERE id=? AND status='in_transit'", shipmentId);
    if (r.changes) void this.#webhook("courier", { id: shipmentId });
    return r.changes > 0;
  }
  async #webhook(who: "bank" | "courier", body: object) {
    const raw = JSON.stringify(body);
    await fetch(`${this.#cfg.baseUrl}/webhooks/${who}`, {
      method: "POST", body: raw, signal: AbortSignal.timeout(5000),
      headers: { "content-type": "application/json", "x-world-signature": hmac512(this.#cfg.webhookSecret, raw) },
    }).catch(() => {}); // A lost webhook is normal life; reconciliation picks the transfer up.
  }

  handle(req: IncomingMessage, res: ServerResponse, url: URL, body: any) {
    const send = (code: number, data: object) => { res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(data)); };
    if (req.headers.authorization !== `Bearer ${this.#cfg.worldKey}`) return send(401, { error: "unauthorised" });
    if (Math.random() < this.faults.error) return send(503, { error: "injected: service unavailable" });
    // The nastiest failure: the work is done but the caller never hears about it.
    const reply = (data: object) => Math.random() < this.faults.dropResponse ? send(504, { error: "injected: response lost" }) : send(200, data);
    const path = `${req.method} ${url.pathname.replace("/world", "")}`;

    if (path === "POST /bank/accounts") {
      this.db.run("INSERT INTO accounts VALUES (?,?) ON CONFLICT (ref) DO NOTHING", accountNumber(), String(body.ref));
      return reply(this.db.get<object>("SELECT account FROM accounts WHERE ref=?", String(body.ref))!);
    }
    const credit = (t: any): Credit => ({ externalId: t.id, account: t.account, amount: t.amount, sender: t.sender, settled: true });
    if (path === "GET /bank/transfers")
      return reply({ credits: this.db.all<any>("SELECT * FROM transfers WHERE account=? ORDER BY ts", url.searchParams.get("account") ?? "").map(credit) });
    if (path.startsWith("GET /bank/transfers/")) {
      const t = this.db.get<any>("SELECT * FROM transfers WHERE id=?", decodeURIComponent(path.split("/").at(-1)!));
      return reply({ credit: t ? credit(t) : null });
    }
    if (path === "POST /bank/refunds") {
      const p = readPermit(body.permit, this.#gateKey);
      if (!p || p.action !== "refund" || p.idem !== body.idem || p.amount !== body.amount) { this.refusedPermits++; return send(403, { error: "no valid permit" }); }
      this.db.run("INSERT INTO refunds VALUES (?,?,?,?) ON CONFLICT DO NOTHING", p.idem, p.order, p.amount, Date.now());
      return reply({ ok: true });
    }
    if (path === "POST /courier/dispatch") {
      const p = readPermit(body.permit, this.#gateKey);
      if (!p || p.action !== "release_goods" || p.idem !== body.idem || p.order !== body.orderId) { this.refusedPermits++; return send(403, { error: "no valid permit" }); }
      this.db.run("INSERT INTO shipments VALUES (?,?,?,'in_transit',?) ON CONFLICT (idem) DO NOTHING", shortId("CFM"), p.idem, p.order, Date.now());
      return reply(this.db.get<object>("SELECT id FROM shipments WHERE idem=?", p.idem)!);
    }
    if (path.startsWith("GET /courier/shipments/"))
      return reply({ shipment: this.db.get<object>("SELECT id, order_id, status FROM shipments WHERE id=?", path.split("/").at(-1)!) ?? null });
    return send(404, { error: "not found" });
  }
}
