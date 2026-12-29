import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { flutterwaveConfig, type FlutterwaveConfig } from "../payments/flutterwave.ts";

export interface Config {
  port: number;
  dataDir: string;
  baseUrl: string;
  /** Shared secret the simulated bank and courier sign their webhooks with. */
  webhookSecret: string;
  /** Lets our server-side code call the simulated bank and courier. Never sent to a browser. */
  worldKey: string;
  /** Real test-mode card payments, offered beside the simulated bank. */
  flutterwave: FlutterwaveConfig | null;
  llm: { baseUrl: string; apiKey: string; model: string; fallbackModel: string | null } | null;
  llmTimeoutMs: number;
  paymentWindowMs: number;
  /** Worker processes sharing the queue. */
  workers: number;
  /** Jobs one worker process may have in progress at once. */
  slots: number;
  reconcileEveryMs: number;
  /** After an order is paid or closed we keep looking for stray transfers, less often, for a day. */
  lateReconcileEveryMs: number;
}

/** Secrets that must be the same in the server and worker processes, and survive a restart. */
function persistedSecret(dataDir: string, name: string): string {
  const file = join(dataDir, `${name}.secret`);
  if (!existsSync(file)) {
    try {
      writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
  return readFileSync(file, "utf8").trim();
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, over: Partial<Config> = {}): Config {
  const dataDir = over.dataDir ?? env.DATA_DIR ?? "data";
  mkdirSync(dataDir, { recursive: true });
  const port = over.port ?? Number(env.PORT ?? 8080);
  const llm =
    env.LLM_API_KEY && env.LLM_BASE_URL && env.LLM_MODEL
      ? {
          baseUrl: env.LLM_BASE_URL.replace(/\/$/, ""),
          apiKey: env.LLM_API_KEY,
          model: env.LLM_MODEL,
          fallbackModel: env.LLM_FALLBACK_MODEL || null,
        }
      : null;
  return {
    port,
    dataDir,
    baseUrl: env.INTERNAL_BASE_URL ?? `http://127.0.0.1:${port}`,
    webhookSecret: env.WEBHOOK_SECRET ?? persistedSecret(dataDir, "webhook"),
    worldKey: env.WORLD_KEY ?? persistedSecret(dataDir, "world"),
    flutterwave: over.flutterwave !== undefined ? over.flutterwave : flutterwaveConfig(env),
    llm,
    llmTimeoutMs: Number(env.LLM_TIMEOUT_MS ?? 15_000),
    paymentWindowMs: Number(env.PAYMENT_WINDOW_MS ?? 60 * 60_000),
    slots: Math.min(256, Math.max(2, Math.trunc(Number(env.WORKER_SLOTS || 48)) || 48)),
    workers: Math.min(32, Math.max(1, Math.trunc(Number(env.WORKERS || 1)) || 1)),
    reconcileEveryMs: Number(env.RECONCILE_EVERY_MS ?? 30_000),
    lateReconcileEveryMs: Number(env.LATE_RECONCILE_EVERY_MS ?? 10 * 60_000),
    ...over,
  };
}
