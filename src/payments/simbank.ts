import type { Config } from "../core/config.ts";
import { http, signatureOk, type Credit, type PaymentProvider } from "./provider.ts";

/** Client for the simulated bank in src/world. It talks HTTP, exactly as it would to a real one. */
export function simBank(cfg: Config): PaymentProvider {
  const call = <T>(path: string, body?: object) =>
    http<T>(`${cfg.baseUrl}/world/bank${path}`, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${cfg.worldKey}`, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  return {
    name: "simulated bank",
    open: async (ref) => ({ account: (await call<{ account: string }>("/accounts", { ref })).account, url: null }),
    readWebhook(raw, headers) {
      if (!signatureOk(cfg.webhookSecret, raw, headers["x-world-signature"])) return null;
      const { id, account } = JSON.parse(raw.toString());
      return typeof id === "string" && typeof account === "string" ? { externalId: id, account } : null;
    },
    fetch: async (id) => (await call<{ credit: Credit | null }>(`/transfers/${encodeURIComponent(id)}`)).credit,
    list: async (account) => (await call<{ credits: Credit[] }>(`/transfers?account=${account}`)).credits,
    refund: async (r) => void (await call("/refunds", r)),
  };
}
