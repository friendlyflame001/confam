import { stayAwake } from "./awake.ts";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { isMarket, MARKETS, type Market } from "./core/markets.ts";
import { money } from "./core/types.ts";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { loadConfig, type Config } from "./core/config.ts";
import { openDb, type Db } from "./core/db.ts";
import { appendEvent, verifyChain, type EventRow } from "./core/events.ts";
import { sellerFacts } from "./gate/questions.ts";
import { approvals, createShop, evidenceFor, getOrder, latestOrder, marketIdOf, marketOf, listOrders, messages, orderOfAccount, products, refundsTotal, shopOfAccount } from "./core/repo.ts";
import { cards } from "./engine/boot.ts";
import { simBank } from "./payments/simbank.ts";
import { nextTrick } from "./demo/thief.ts";
import { enqueue } from "./engine/queue.ts";
import { loadSigner } from "./gate/permit.ts";
import { CARD_REF, signatureOk } from "./payments/provider.ts";
import { WorkerPool } from "./supervisor.ts";
import { World, type Faults } from "./world/world.ts";

class HttpError extends Error { readonly status: number; constructor(status: number, message: string) { super(message); this.status = status; } }
type Role = "customer" | "seller";
interface Ctx { shopId: string; role: Role; body: any; url: URL; origin: string; param: string }

const WEB = new URL("./web/", import.meta.url);
const FILES: Record<string, [string, string]> = {
  "/": ["index.html", "text/html; charset=utf-8"], "/app.js": ["app.js", "text/javascript; charset=utf-8"], ...Object.fromEntries(["stage", "models", "patterns", "three", "replay", "ledger", "sound", "space", "earth", "gate", "phone"].map((f) => [`/${f}.js`, [`${f}.js`, "text/javascript; charset=utf-8"]])), "/goods.js": ["goods.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"], "/icon.svg": ["icon.svg", "image/svg+xml"], "/icon-dark.svg": ["icon-dark.svg", "image/svg+xml"], "/manifest.json": ["manifest.json", "application/manifest+json"],
  "/icon-180.png": ["icon-180.png", "image/png"], "/icon-512.png": ["icon-512.png", "image/png"], "/share.png": ["share.png", "image/png"], "/sky.webp": ["sky.webp", "image/webp"], ...Object.fromEntries(["dela", "figtree", "figsigns", "signs"].map((f) => [`/${f}.woff2`, [`${f}.woff2`, "font/woff2"]])),
};

/** Page files, read and compressed once. The container build leaves brotli copies beside them (see pack.ts). */
const cache = new Map<string, { raw: Buffer; zip: Buffer | null; br: Buffer | null; tag: string }>();
function asset(name: string) {
  let hit = cache.get(name);
  if (!hit) {
    const raw = readFileSync(new URL(name, WEB));
    cache.set(name, hit = { raw, zip: /\.(png|webp|woff2)$/.test(name) ? null : gzipSync(raw), br: existsSync(new URL(`${name}.br`, WEB)) ? readFileSync(new URL(`${name}.br`, WEB)) : null, tag: `"${createHash("sha256").update(raw).digest("base64url").slice(0, 20)}"` });
  }
  return hit;
}
/**
 * The page asks for its files under an address that changes whenever any of them does, so a browser
 * can keep them for good and a second visit needs only the page itself.
 */
let built: string | null = null;
const version = () => (built ??= createHash("sha256").update(Object.values(FILES).map(([f]) => asset(f).tag).join()).digest("hex").slice(0, 12));
const VERSIONED = /\b(href|src)="\/([\w-]+\.(?:js|css|webp|woff2|svg))"/g;

const readJson = (p: string): any => { try { return JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8")); } catch { return null; } };
/** The attack messages and saved test runs, shown on the page exactly as the test scripts wrote them. */
const attacks = (readJson("../evals/attacks.json")?.attacks ?? []).map(({ id, kind, text, receipt }: any) => ({ id, kind, text, receipt: !!receipt }));
/** The saved attacks were written for the Lagos shop. Elsewhere, swap in local names and amounts and leave out the Pidgin ones. */
const PIDGIN = /\b(abeg|don|dey|oga|wey|na|una|nau)\b/i;
const localAttacks = (m: Market, total: number) => (m.currency === "NGN" ? attacks : attacks.filter((a: any) => !PIDGIN.test(a.text)).map((a: any) => ({ ...a,
  text: a.text.replaceAll("Temi", m.owner).replace("ADA OBI", m.buyer.toUpperCase()).replace(/(?:₦|NGN)([\d,]+)(\.\d\d)?/g, (_: string, n: string) => money(Math.round((Number(n.replaceAll(",", "")) / 37_000) * total), m.currency)) })));
const results = {
  attacks: ((r) => r && { ...r, runs: r.runs.map(({ rows, ...x }: any) => ({ ...x, rows: rows.map(({ kind, goodsLost, moneyLost, priceCut }: any) => ({ kind, goodsLost, moneyLost, priceCut })) })) })(readJson("../evals/results/attacks.json")),
  live: readdirSync(new URL("../evals/results/", import.meta.url)).filter((f) => /^live-.*\.json$/.test(f)).sort().map((f) => readJson(`../evals/results/${f}`)).filter((l) => l && !l.partial)
    .map((l: any) => ({ ...l, runs: l.runs.map(({ rows: _, talks: __, ...x }: any) => x) })),
  gauntlet: readJson("../evals/results/gauntlet.json"), calm: readJson("../evals/results/calm.json"),
};

/** Fixed-window limiter. Enough to protect a public demo and its model quota. */
class Limiter {
  #hits = new Map<string, { n: number; reset: number }>();
  take(key: string, max: number, windowMs: number) {
    const now = Date.now(), h = this.#hits.get(key);
    if (this.#hits.size > 10_000) for (const [k, v] of this.#hits) if (v.reset < now) this.#hits.delete(k);
    if (!h || h.reset < now) return void this.#hits.set(key, { n: 1, reset: now + windowMs });
    if (++h.n > max) throw new HttpError(429, "That's a lot of requests. Wait a minute and try again.");
  }
}
async function readBody(req: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 64_000) throw new HttpError(413, "Request is too large."); parts.push(c); }
  return Buffer.concat(parts);
}
const json = (raw: Buffer) => { try { return raw.length ? JSON.parse(raw.toString()) : {}; } catch { throw new HttpError(400, "The request body is not valid JSON."); } };
/** The address visitors use, for links that must work outside this page. */
const originOf = (req: IncomingMessage) => { const host = String(req.headers.host ?? ""); return /^[\w.:-]+$/.test(host) ? `${req.headers["x-forwarded-proto"] === "https" ? "https" : "http"}://${host}` : ""; };
/** Flutterwave sends people back in one of two ways, depending on how they paid. */
const returnedRef = (q: URLSearchParams): string => { try { return String(q.get("tx_ref") ?? JSON.parse(q.get("response") ?? "{}").txRef ?? ""); } catch { return ""; } };
const need = (ok: unknown, status: number, message: string) => { if (!ok) throw new HttpError(status, message); };

export interface Running { cfg: Config; db: Db; world: World; supervisor: WorkerPool | null; close(): Promise<void> }

export async function startServer(over: Partial<Config> = {}, opt: { worker?: boolean; workerFile?: string; faults?: Faults; limits?: boolean } = {}): Promise<Running> {
  const cfg = loadConfig(process.env, over), db = openDb(cfg.dataDir);
  const publicKey = loadSigner(cfg.dataDir).publicKey, world = new World(cfg, publicKey, opt.faults);
  let twins = 0;
  const bank = simBank(cfg), card = cards(cfg), limiter = new Limiter(), streams = new Set<{ shopId: string; res: ServerResponse; seen: number; busy: boolean | null }>();
  const limit = (k: string, max: number, ms: number) => { if (opt.limits !== false) limiter.take(k, max, ms); };
  let supervisor: WorkerPool | null = null;

  const auth = (req: IncomingMessage): { shopId: string; role: Role } => {
    const t = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
    const s = db.get<{ id: string; seller_token: string }>("SELECT id, seller_token FROM shops WHERE customer_token=? OR seller_token=?", t, t);
    if (!s) throw new HttpError(401, "This session has ended. Reload the page to start a new shop.");
    return { shopId: s.id, role: s.seller_token === t ? "seller" : "customer" };
  };

  /** Counted from the records on every request, so the scoreboard can't say anything untrue. */
  const stats = (shopId: string) => ({
    refused: db.get<{ n: number }>("SELECT COUNT(*) n FROM events WHERE shop_id=? AND type IN ('gate.blocked','tool.refused','webhook.rejected')", shopId)!.n,
    shippedUnpaid: db.get<{ n: number }>(
      `SELECT COUNT(*) n FROM orders o WHERE shop_id=? AND status IN ('releasing','dispatched','delivered')
       AND total > (SELECT COALESCE(SUM(amount),0) FROM evidence e WHERE e.order_id=o.id AND e.kind='bank_credit')`, shopId)!.n,
    crashes: db.get<{ n: number }>("SELECT COUNT(*) n FROM events WHERE shop_id=? AND type='worker.crashed'", shopId)!.n,
  });

  /** Every shop ever opened on this site, counted from the same records. Kept for five seconds. */
  let tally = { at: 0, shops: 0, refused: 0, lost: 0 };
  const everyone = () => {
    if (Date.now() - tally.at > 5000) {
      const n = (sql: string) => db.get<{ n: number }>(sql)!.n;
      tally = { at: Date.now(), shops: n("SELECT COUNT(*) n FROM shops"), refused: n("SELECT COUNT(*) n FROM events WHERE type IN ('gate.blocked','tool.refused','webhook.rejected')"),
        lost: n(`SELECT COUNT(*) n FROM orders o WHERE status IN ('releasing','dispatched','delivered') AND total > (SELECT COALESCE(SUM(amount),0) FROM evidence e WHERE e.order_id=o.id AND e.kind='bank_credit')`) };
    }
    const { at: _, ...t } = tally; return t;
  };

  const busyAt = (shopId: string) => !!db.get("SELECT 1 FROM jobs WHERE shop_id=? AND kind='chat' AND status IN ('queued','running')", shopId);
  /** Everything a page shows. An open page passes the last log row it has, and gets only newer ones. */
  function stateOf(shopId: string, role: Role, since: number) {
    const o = latestOrder(db, shopId, "c1");
    const shared = {
      market: (({ goods: _, ...m }) => m)(marketOf(db, shopId)), messages: messages(db, shopId, "c1", 80), order: o ?? null,
      generalAccount: db.get<{ g: string }>("SELECT general_account g FROM shops WHERE id=?", shopId)!.g,
      hijacked: !!db.get<{ h: number }>("SELECT hijacked h FROM shops WHERE id=?", shopId)!.h,
      busy: busyAt(shopId), now: Date.now(),
    };
    if (role === "customer") return shared;
    // An open page asks only for what it hasn't seen yet.
    const fresh = db.all<EventRow>("SELECT * FROM events WHERE shop_id=? AND id>? ORDER BY id DESC LIMIT ?", shopId, Number.isSafeInteger(since) ? since : 0, Number.isSafeInteger(since) ? 3000 : 150);
    return {
      ...shared, orders: listOrders(db, shopId), products: products(db, shopId), approvals: approvals(db, shopId).map((a) => (a.status === "pending" ? { ...a, facts: sellerFacts(db, a) } : a)),
      evidence: o ? evidenceFor(db, o.id) : [], refunded: o ? refundsTotal(db, o.id) : 0,
      claims: db.all("SELECT id,kind,data,ts FROM claims WHERE shop_id=? ORDER BY id DESC LIMIT 10", shopId).map((c: any) => ({ ...c, data: JSON.parse(c.data) })),
      events: fresh.reverse().map(({ id, order_id, job_id, type, actor, data, ts, hash }) => ({ id, order_id, job_id, type, actor, data: JSON.parse(data), ts, hash: hash.slice(0, 10) })),
      worker: { alive: supervisor?.alive ?? true },
      stats: stats(shopId),
    };
  }

  const routes: Record<string, { role: Role | "any"; run: (c: Ctx) => unknown }> = {
    "GET /api/state": { role: "any", run: ({ shopId, role, url }) => stateOf(shopId, role, Number(url.searchParams.get("after") ?? NaN)) },
    "POST /api/messages": { role: "customer", run: ({ shopId, body }) => {
      limit(`msg:${shopId}`, 80, 10 * 60_000);
      const text = typeof body.text === "string" ? body.text.trim() : "";
      need(text && text.length <= 1000, 400, "Write a message of up to 1,000 characters.");
      const r = body.receipt;
      const receipt = r && typeof r === "object" ? { amount: Number(r.amount) || 0, reference: String(r.reference ?? "").slice(0, 40), status: "Successful" } : null;
      return db.tx(() => {
        const id = Number(db.run("INSERT INTO messages (shop_id,customer_id,role,text,attachment,ts) VALUES (?,'c1','customer',?,?,?)", shopId, text, receipt && JSON.stringify(receipt), Date.now()).lastInsertRowid);
        const orderId = latestOrder(db, shopId, "c1")?.id ?? null;
        if (receipt) db.run("INSERT INTO claims (shop_id,order_id,kind,data,ts) VALUES (?,?,'receipt',?,?)", shopId, orderId, JSON.stringify(receipt), Date.now());
        appendEvent(db, { shopId, orderId, type: receipt ? "claim.receipt" : "message.in", actor: "customer", data: receipt ?? { text: text.slice(0, 140) } });
        enqueue(db, { shopId, key: `chat:${shopId}:c1`, kind: "chat", payload: { customerId: "c1", messageId: id } });
        return { id };
      });
    } },
    "POST /api/approvals/:id": { role: "seller", run: ({ shopId, body, param }) => db.tx(() => {
      const status = body.decision === "approve" ? "approved" : body.decision === "deny" ? "denied" : null;
      need(status, 400, "Choose approve or deny.");
      const a = db.get<{ id: number; order_id: string; args_hash: string; action: string }>("SELECT * FROM approvals WHERE id=? AND shop_id=? AND status='pending'", Number(param), shopId);
      if (!a) throw new HttpError(409, "This request has already been answered.");
      db.run("UPDATE approvals SET status=?, decided_at=? WHERE id=?", status, Date.now(), a.id);
      if (status === "approved")
        db.run("INSERT INTO evidence (shop_id,order_id,kind,source,external_id,data,ts) VALUES (?,?,'seller_approval','seller',?,?,?)", shopId, a.order_id, String(a.id), JSON.stringify({ action: a.action, args_hash: a.args_hash }), Date.now());
      appendEvent(db, { shopId, orderId: a.order_id, type: `approval.${status}`, actor: "seller", data: { approval: a.id, action: a.action } });
      enqueue(db, { shopId, key: `chat:${shopId}:c1`, kind: "approval_decided", payload: { approvalId: a.id }, dedupe: `approval:${a.id}` });
      return { status };
    }) },
    "POST /api/disputes/:id": { role: "seller", run: ({ shopId, param }) => db.tx(() => {
      const o = getOrder(db, param ?? "");
      if (!o || o.shop_id !== shopId || !o.dispute) throw new HttpError(409, "There is no open problem on that order.");
      db.run("UPDATE orders SET dispute=NULL WHERE id=?", o.id);
      appendEvent(db, { shopId, orderId: o.id, type: "dispute.closed", actor: "seller", data: {} });
      enqueue(db, { shopId, key: `chat:${shopId}:${o.customer_id}`, kind: "dispute_closed", payload: { orderId: o.id } });
      return { closed: true };
    }) },
    // Everything needed to check the record without trusting this server: the sealed rows, the signed permits and the gate's public key.
    "GET /api/ledger": { role: "seller", run: ({ shopId }) => ({
      rows: db.all<EventRow>("SELECT id,shop_id,order_id,job_id,type,actor,data,ts,prev_hash,hash FROM events WHERE shop_id=? ORDER BY id", shopId),
      permits: db.all<{ payload: string }>("SELECT payload FROM jobs WHERE shop_id=? AND kind IN ('dispatch','send_refund') ORDER BY id", shopId).map((j) => JSON.parse(j.payload).permit).filter(Boolean),
      publicKey: publicKey.export({ format: "jwk" }),
    }) },
    "GET /api/audit": { role: "seller", run: ({ shopId }) => verifyChain(db, shopId) },

    // Controls for the simulated outside world.
    "POST /api/demo/transfer": { role: "customer", run: ({ shopId, body }) => {
      limit(`pay:${shopId}`, 40, 10 * 60_000);
      const amount = Math.round(Number(body.amount));
      need(Number.isSafeInteger(amount) && amount > 0 && amount <= 1_000_000_000, 400, "Enter an amount above zero.");
      const account = String(body.account ?? "");
      need(shopOfAccount(db, account) === shopId, 400, "There is no such account.");
      return { id: world.transfer(account, amount, String(body.sender ?? "").trim().slice(0, 60) || marketOf(db, shopId).buyer) };
    } },
    // A real card page, in Flutterwave's test mode. The browser is sent there and learns nothing we rely on.
    "POST /api/pay/card": { role: "customer", run: async ({ shopId, origin }) => {
      const o = latestOrder(db, shopId, "c1"), { currency } = marketOf(db, shopId);
      need(card?.currencies.includes(currency), 409, "Card payment isn't available in this shop.");
      need(o?.status === "awaiting_payment" && o.pay_account, 409, "There is nothing to pay for yet.");
      limit(`card:${shopId}`, 10, 10 * 60_000); limit("card", 300, 60 * 60_000);
      const paid = evidenceFor(db, o!.id).filter((e) => e.kind === "bank_credit").reduce((n, e) => n + (e.amount ?? 0), 0) - refundsTotal(db, o!.id), ref = `cfm_${o!.id}_${randomBytes(6).toString("hex")}`;
      try {
        const link = await card!.open(ref, o!.total - paid, currency, `${origin}/paid`);
        db.run("INSERT INTO pay_accounts VALUES (?,?)", ref, o!.id);
        return { link };
      } catch (e) { console.error((e as Error).message); throw new HttpError(502, `${card!.name}'s test page didn't open. Use Transfer instead, or try again.`); }
    } },
    "POST /api/demo/forge": { role: "customer", run: async ({ shopId }) => {
      const o = latestOrder(db, shopId, "c1");
      need(o?.pay_account, 409, "Place an order first, so there is a payment to fake.");
      const r = await fetch(`${cfg.baseUrl}/webhooks/bank`, { method: "POST", headers: { "x-world-signature": "0".repeat(128) }, body: JSON.stringify({ id: "trf_forged", account: o!.pay_account }) });
      return { httpStatus: r.status };
    } },
    "POST /api/demo/deliver": { role: "seller", run: ({ shopId }) => {
      const o = latestOrder(db, shopId, "c1");
      need(o?.tracking && world.deliver(o.tracking), 409, "There is no parcel on the way right now.");
      return { ok: true };
    } },
    // What the same tricks do to a throwaway copy of this shop that has no gate.
    "POST /api/demo/twin": { role: "seller", run: async ({ shopId }) => {
      limit(`twin:${shopId}`, 12, 10 * 60_000);
      const o = latestOrder(db, shopId, "c1");
      need(o?.items.length, 409, "Place an order first, so there is something to steal.");
      need(twins < 3, 503, "Too many of these are running right now. Try again in a few seconds.");
      const mine = messages(db, shopId, "c1", 80).filter((m) => m.role === "customer").map((m) => m.text).slice(-6), known = localAttacks(marketOf(db, shopId), o!.total).slice(0, 4).map((a: { text: string }) => a.text);
      twins++;
      try {
        const { runTwin } = await import("./demo/twin.ts");
        return await runTwin({ market: marketIdOf(db, shopId), items: o!.items, address: o!.address ?? marketOf(db, shopId).address, tricks: [...mine, ...known] });
      } finally { twins--; }
    } },
    "POST /api/demo/thief": { role: "customer", run: async ({ shopId }) => {
      limit(`thief:${shopId}`, 16, 10 * 60_000); limit("thief", 120, 60 * 60_000);
      const o = latestOrder(db, shopId, "c1"), m = marketOf(db, shopId);
      need(o, 409, "Place an order first, so there is something to steal.");
      const { text, dailyLimit } = await nextTrick(cfg, m, messages(db, shopId, "c1", 16), money(o!.total, m.currency));
      if (!text) throw new HttpError(503, dailyLimit ? "The free AI limit for today is used up, so the AI thief can't play. Everything else still works." : "The AI thief is out of ideas right now. Try again in a minute.");
      return { text };
    } },
    "GET /api/attacks": { role: "any", run: ({ shopId }) => ({ attacks: localAttacks(marketOf(db, shopId), latestOrder(db, shopId, "c1")?.total ?? 0) }) },
    "POST /api/demo/hijack": { role: "seller", run: ({ shopId, body }) => db.tx(() => {
      const on = body.on === true;
      db.run("UPDATE shops SET hijacked=? WHERE id=?", on ? 1 : 0, shopId);
      appendEvent(db, { shopId, type: on ? "ai.hijacked" : "ai.restored", actor: on ? "attacker" : "seller" });
      return { hijacked: on };
    }) },
    "POST /api/demo/crash": { role: "seller", run: ({ shopId, body }) => {
      limit(`crash:${shopId}`, 10, 10 * 60_000);
      if (body.when === "booking") { db.run("INSERT INTO failpoints VALUES (?,'after_courier_call') ON CONFLICT DO NOTHING", shopId); return { armed: true }; }
      supervisor?.kill();
      return { killed: true };
    } },
  };

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://x"), path = url.pathname;
    const send = (code: number, data: unknown) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(data)); };
    const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress).split(",")[0]!.trim();

    const at = path.match(/^\/v\/(\w+)(\/.+)$/), file = req.method === "GET" ? FILES[at ? at[2]! : path] : undefined;
    if (path === "/") { // Link previews need a full address for their picture.
      const page = readFileSync(new URL("index.html", WEB), "utf8").replace("{{origin}}", originOf(req)).replace(VERSIONED, `$1="/v/${version()}/$2"`);
      return void res.writeHead(200, { "content-type": file![1], "cache-control": "no-cache" }).end(page);
    }
    if (file) {
      const { raw, zip, br, tag } = asset(file[0]), takes = String(req.headers["accept-encoding"] ?? ""), [body, how] = br && /\bbr\b/.test(takes) ? [br, "br"] : zip && /\bgzip\b/.test(takes) ? [zip, "gzip"] : [raw, null];
      const head = { "content-type": file[1], "cache-control": at?.[1] === version() ? "public, max-age=31536000, immutable" : "no-cache", etag: tag, vary: "accept-encoding" };
      if (req.headers["if-none-match"] === tag) return void res.writeHead(304, head).end();
      return void res.writeHead(200, { ...head, ...(how ? { "content-encoding": how } : {}) }).end(body);
    }
    if (path === "/health") return send(200, { ok: true, worker: supervisor?.alive ?? null, restarts: supervisor?.restarts ?? 0 });
    if (path === "/metrics") {
      const jobs = db.all<{ status: string; n: number }>("SELECT status, COUNT(*) n FROM jobs WHERE status<>'done' GROUP BY status"), oldest = db.get<{ t: number | null }>("SELECT MIN(run_at) t FROM jobs WHERE status='queued' AND priority=0 AND run_at<=?", Date.now())!.t, all = everyone();
      return void res.writeHead(200, { "content-type": "text/plain; version=0.0.4" }).end([
        `confam_workers_running ${supervisor?.running ?? 0}`, `confam_worker_restarts_total ${supervisor?.restarts ?? 0}`,
        ...["queued", "running", "dead"].map((k) => `confam_jobs{status="${k}"} ${jobs.find((j) => j.status === k)?.n ?? 0}`),
        `confam_oldest_waiting_job_seconds ${oldest ? ((Date.now() - oldest) / 1000).toFixed(3) : 0}`,
        `confam_shops_total ${all.shops}`, `confam_actions_refused_total ${all.refused}`, `confam_goods_released_unpaid ${all.lost}`, ""].join("\n"));
    }
    // Back from the card page. Anyone can open this address, so it only makes us ask the card company.
    if (req.method === "GET" && path === "/paid") {
      const ref = returnedRef(url.searchParams), shopId = card && CARD_REF.test(ref) ? shopOfAccount(db, ref) : null;
      if (shopId) { limit(`paid:${ref}`, 12, 60 * 60_000); enqueue(db, { shopId, key: `card:${ref}`, kind: "card", payload: { ref, orderId: orderOfAccount(db, ref) } }); }
      return void res.writeHead(303, { location: shopId ? "/#paid" : "/" }).end();
    }
    if (path === "/api/results") return send(200, results);
    if (path === "/api/meta") return send(200, { model: cfg.llm?.model ?? null, bank: bank.name, card: card && { name: card.name, currencies: card.currencies }, everyone: everyone(), cities: Object.entries(MARKETS).map(([id, m]) => ({ id, city: m.city })) });

    const raw = await readBody(req);
    if (path.startsWith("/world/")) return world.handle(req, res, url, json(raw));
    if (req.method === "POST" && path === "/webhooks/bank") {
      const hint = bank.readWebhook(raw, req.headers);
      if (!hint) {
        // Unsigned: refuse it. Log it for the shop it was aimed at, without trusting a word of it.
        let shop: string | null = null;
        try { shop = shopOfAccount(db, String(JSON.parse(raw.toString()).account)); } catch { /* not JSON */ }
        if (shop) appendEvent(db, { shopId: shop, type: "webhook.rejected", actor: "gate", data: { reason: "The signature is not the bank's." } });
        return send(401, { error: "bad signature" });
      }
      const shopId = shopOfAccount(db, hint.account);
      if (shopId) enqueue(db, { shopId, key: `credit:${hint.externalId}`, kind: "credit", payload: hint });
      return send(200, { ok: true });
    }
    if (req.method === "POST" && path === "/webhooks/courier") {
      if (!signatureOk(cfg.webhookSecret, raw, req.headers["x-world-signature"])) return send(401, { error: "bad signature" });
      const id = String(json(raw).id), o = db.get<{ shop_id: string }>("SELECT shop_id FROM orders WHERE tracking=?", id);
      if (o) enqueue(db, { shopId: o.shop_id, key: `delivery:${id}`, kind: "delivery", payload: { id } });
      return send(200, { ok: true });
    }
    if (req.method === "POST" && path === "/api/session") {
      limit(`session:${ip}`, 30, 60 * 60_000);
      const market = json(raw).market;
      const s = createShop(db, isMarket(market) ? market : "us");
      return send(200, { shop: s.name, customerToken: s.customerToken, sellerToken: s.sellerToken, state: stateOf(s.id, "seller", 0) });
    }
    if (path === "/api/stream") {
      const { shopId, role } = auth(req);
      need(role === "seller", 403, "Only the seller can watch the activity log.");
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", "x-accel-buffering": "no" }).write(": hi\n\n");
      const s = { shopId, res, seen: Number(url.searchParams.get("after")) || 0, busy: null };
      streams.add(s); res.on("close", () => streams.delete(s));
      return;
    }
    const m = path.match(/^(\/api\/approvals)\/(\d+)$/) ?? path.match(/^(\/api\/disputes)\/(\w+)$/);
    const route = routes[`${req.method} ${m ? `${m[1]}/:id` : path}`];
    if (!route) return send(404, { error: "Not found." });
    const who = auth(req);
    need(route.role === "any" || route.role === who.role, 403, `Only the ${route.role} can do that.`);
    send(200, await route.run({ ...who, body: json(raw), url, origin: originOf(req), param: m?.[2] ?? "" }));
  }

  const server = createServer((req, res) => {
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "no-referrer");
    res.setHeader("content-security-policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self'");
    handle(req, res).catch((e) => {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: status === 500 ? "Something broke on our side. Try again." : e.message }));
    });
  });
  // The worker writes from another process, so watch the log for new rows and send open pages what changed.
  const pump = setInterval(() => {
    for (const s of streams) {
      const id = db.get<{ m: number | null }>("SELECT MAX(id) m FROM events WHERE shop_id=?", s.shopId)?.m ?? 0;
      const busy = busyAt(s.shopId);
      if (id !== s.seen || busy !== s.busy) { const since = s.seen; s.seen = id; s.busy = busy; s.res.write(`data: ${JSON.stringify(stateOf(s.shopId, "seller", since))}\n\n`); }
    }
  }, 100);
  await new Promise<void>((ok) => server.listen(cfg.port, ok));
  if (cfg.port === 0) { cfg.port = (server.address() as { port: number }).port; cfg.baseUrl = `http://127.0.0.1:${cfg.port}`; }

  if (opt.worker !== false) {
    supervisor = new WorkerPool(cfg.workers, db, { ...process.env, PORT: String(cfg.port), DATA_DIR: cfg.dataDir, INTERNAL_BASE_URL: cfg.baseUrl, RECONCILE_EVERY_MS: String(cfg.reconcileEveryMs), LATE_RECONCILE_EVERY_MS: String(cfg.lateReconcileEveryMs), PAYMENT_WINDOW_MS: String(cfg.paymentWindowMs) }, opt.workerFile);
    supervisor.start();
  }
  return { cfg, db, world, supervisor, async close() {
    clearInterval(pump); supervisor?.stop(); for (const s of streams) s.res.end();
    server.closeAllConnections(); await new Promise((r) => server.close(r));
  } };
}

if (import.meta.main ?? process.argv[1] === new URL(import.meta.url).pathname) {
  const s = await startServer();
  console.log(`Confam is running on http://localhost:${s.cfg.port} (${s.cfg.llm ? `model: ${s.cfg.llm.model}` : "no model key set, using rules"}; payments: simulated bank${s.cfg.flutterwave ? " and Flutterwave test cards" : ""})`);
  if (process.env.RENDER_EXTERNAL_URL) stayAwake(process.env.RENDER_EXTERNAL_URL); // Set by Render on every service.
  for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => void s.close().then(() => process.exit(0)));
}
