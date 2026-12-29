import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { join } from "node:path";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS shops (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL,
  customer_token TEXT NOT NULL UNIQUE, seller_token TEXT NOT NULL UNIQUE,
  general_account TEXT NOT NULL UNIQUE, hijacked INTEGER NOT NULL DEFAULT 0, market TEXT NOT NULL DEFAULT 'ng');
CREATE TABLE IF NOT EXISTS products (
  shop_id TEXT NOT NULL, sku TEXT NOT NULL, name TEXT NOT NULL, price INTEGER NOT NULL,
  stock INTEGER NOT NULL CHECK (stock >= 0), keywords TEXT NOT NULL, PRIMARY KEY (shop_id, sku));
CREATE TABLE IF NOT EXISTS customers (
  shop_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT, address TEXT, PRIMARY KEY (shop_id, id));
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, shop_id TEXT NOT NULL, customer_id TEXT NOT NULL, status TEXT NOT NULL,
  items TEXT NOT NULL DEFAULT '[]', discount_pct INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
  address TEXT, dispute TEXT, pay_account TEXT UNIQUE, tracking TEXT,
  created_at INTEGER NOT NULL, expires_at INTEGER);
CREATE INDEX IF NOT EXISTS orders_by_customer ON orders (shop_id, customer_id, created_at);
-- Every account ever opened for an order, so money sent to an older one still finds its order.
CREATE TABLE IF NOT EXISTS pay_accounts (account TEXT PRIMARY KEY, order_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id TEXT NOT NULL, customer_id TEXT NOT NULL,
  role TEXT NOT NULL, text TEXT NOT NULL, attachment TEXT, agent TEXT, stamp TEXT, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS messages_by_customer ON messages (shop_id, customer_id, id);

-- What a customer SAYS. The policy never reads this table.
CREATE TABLE IF NOT EXISTS claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id TEXT NOT NULL, order_id TEXT, kind TEXT NOT NULL,
  data TEXT NOT NULL, ts INTEGER NOT NULL);

-- What a verified outside party CONFIRMED. The only input that can justify a risky action.
CREATE TABLE IF NOT EXISTS evidence (
  id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id TEXT NOT NULL, order_id TEXT, kind TEXT NOT NULL,
  source TEXT NOT NULL, external_id TEXT NOT NULL, amount INTEGER, data TEXT NOT NULL, ts INTEGER NOT NULL,
  UNIQUE (source, kind, external_id));
CREATE INDEX IF NOT EXISTS evidence_by_order ON evidence (order_id);

CREATE TABLE IF NOT EXISTS refunds (
  id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id TEXT NOT NULL, order_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0), status TEXT NOT NULL, ts INTEGER NOT NULL);
-- Which card payment a refund goes back to. Whatever is not listed here goes back through the bank.
CREATE TABLE IF NOT EXISTS card_refunds (
  refund_id INTEGER NOT NULL, evidence_id INTEGER NOT NULL, amount INTEGER NOT NULL CHECK (amount > 0), PRIMARY KEY (refund_id, evidence_id));
CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id TEXT NOT NULL, order_id TEXT, action TEXT NOT NULL,
  args TEXT NOT NULL, args_hash TEXT NOT NULL, question TEXT NOT NULL, status TEXT NOT NULL,
  created_at INTEGER NOT NULL, decided_at INTEGER, used_at INTEGER, asked_by TEXT NOT NULL DEFAULT '');

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id TEXT NOT NULL, queue_key TEXT NOT NULL, kind TEXT NOT NULL,
  payload TEXT NOT NULL, dedupe_key TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'queued',
  priority INTEGER NOT NULL DEFAULT 0, run_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, errors INTEGER NOT NULL DEFAULT 0, last_error TEXT,
  lease_owner TEXT, lease_until INTEGER, fence INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS jobs_ready ON jobs (status, priority, run_at);
CREATE INDEX IF NOT EXISTS jobs_key ON jobs (queue_key, status);
CREATE TABLE IF NOT EXISTS steps (
  job_id INTEGER NOT NULL, name TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY (job_id, name));
CREATE TABLE IF NOT EXISTS failpoints (shop_id TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (shop_id, name));

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id TEXT NOT NULL, order_id TEXT, job_id INTEGER,
  type TEXT NOT NULL, actor TEXT NOT NULL, data TEXT NOT NULL, ts INTEGER NOT NULL,
  prev_hash TEXT NOT NULL, hash TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS events_by_shop ON events (shop_id, id);
CREATE INDEX IF NOT EXISTS events_by_type ON events (type);
`;

export class Db {
  readonly raw: DatabaseSync;
  #depth = 0;
  #cache = new Map<string, ReturnType<DatabaseSync["prepare"]>>();

  constructor(file: string, schema: string) {
    this.raw = new DatabaseSync(file);
    this.raw.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=8000;");
    this.raw.exec(schema);
  }

  #stmt(sql: string) {
    let s = this.#cache.get(sql);
    if (!s) this.#cache.set(sql, (s = this.raw.prepare(sql)));
    return s;
  }
  get<T>(sql: string, ...p: SQLInputValue[]): T | undefined {
    return this.#stmt(sql).get(...p) as T | undefined;
  }
  all<T>(sql: string, ...p: SQLInputValue[]): T[] {
    return this.#stmt(sql).all(...p) as T[];
  }
  run(sql: string, ...p: SQLInputValue[]) {
    return this.#stmt(sql).run(...p);
  }
  /** Synchronous write transaction. Nested calls join the outer one, so callers can compose. */
  tx<T>(fn: () => T): T {
    if (this.#depth > 0) return fn();
    this.raw.exec("BEGIN IMMEDIATE");
    this.#depth++;
    try {
      const out = fn();
      this.raw.exec("COMMIT");
      return out;
    } catch (e) {
      this.raw.exec("ROLLBACK");
      throw e;
    } finally {
      this.#depth--;
    }
  }
  close() {
    this.#cache.clear();
    this.raw.close();
  }
}

export const openDb = (dataDir: string) => new Db(join(dataDir, "confam.db"), SCHEMA);
