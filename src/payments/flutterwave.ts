import type { Currency, Minor } from "../core/types.ts";
import type { Credit } from "./provider.ts";

/**
 * Card payments through Flutterwave's v3 API, in test mode only: this shop has no real goods to
 * send, so a live key is refused at start-up. Nothing Flutterwave's page or a browser tells us is
 * believed. Both only lead us to ask Flutterwave's server, by our own reference, what it received.
 */
export interface CardPayments {
  readonly name: string;
  readonly currencies: readonly Currency[];
  /** Create a hosted payment page for one amount and return its address. */
  open(ref: string, amount: Minor, currency: Currency, returnTo: string): Promise<string>;
  /** What arrived under our reference, or null if nothing did. */
  find(ref: string): Promise<(Credit & { currency: string }) | null>;
  /** Throws `Refused` when Flutterwave says no. Any other error means we can't know whether it was sent. */
  refund(r: { idem: string; amount: Minor; credit: string }): Promise<void>;
}
export class Refused extends Error {}
/** Flutterwave's own limit: it will not send back more than a payment brought in. */
export const OVER_LIMIT = /total refunds cannot be greater/i;
export interface FlutterwaveConfig { key: string; url: string }
export function flutterwaveConfig(env: NodeJS.ProcessEnv): FlutterwaveConfig | null {
  const key = env.FLUTTERWAVE_SECRET_KEY?.trim();
  if (!key) return null;
  if (!key.startsWith("FLWSECK_TEST-")) throw new Error("FLUTTERWAVE_SECRET_KEY must be a test key, starting with FLWSECK_TEST-. This shop sells nothing real, so it must never take real money.");
  return { key, url: "https://api.flutterwave.com/v3" };
}

interface Tx { id: number | string; tx_ref: string; amount: number; currency: string; status: string }

export function flutterwave({ key, url }: FlutterwaveConfig): CardPayments {
  const call = async <T>(path: string, body?: object, missing = false): Promise<T | null> => {
    const r = await fetch(url + path, {
      method: body ? "POST" : "GET", signal: AbortSignal.timeout(12_000),
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const d = (await r.json().catch(() => null)) as { status?: string; message?: string; data?: T | string } | null;
    if (r.ok && d?.status === "success") return (d.data as T) ?? null;
    if (missing && (r.status === 404 || r.status === 400)) return null; // Flutterwave has no payment under this reference.
    const said = `Flutterwave ${body ? "POST" : "GET"} ${path.split("?")[0]} returned ${r.status}: ${String(typeof d?.data === "string" ? d.data : d?.message ?? "no message").slice(0, 160)}`;
    throw d?.status === "error" && r.status < 500 ? new Refused(said) : new Error(said);
  };
  return {
    name: "Flutterwave",
    currencies: ["NGN", "USD"],
    async open(ref, amount, currency, returnTo) {
      const d = await call<{ link?: string }>("/payments", {
        tx_ref: ref, amount: (amount / 100).toFixed(2), currency, redirect_url: returnTo, payment_options: currency === "NGN" ? "banktransfer" : "card",
        customer: { email: "customer@example.com", name: "Confam test customer" }, customizations: { title: "Confam test payment" },
      });
      const link = d?.link ?? "";
      if (!/^https:\/\/([\w-]+\.)*(dev-)?flutterwave\.com\//.test(link)) throw new Error("Flutterwave did not return a payment page.");
      return link;
    },
    // The payer's name is left out: in test mode it is the name of whoever owns the Flutterwave account.
    async find(ref) {
      const t = await call<Tx>(`/transactions/verify_by_reference?tx_ref=${encodeURIComponent(ref)}`, undefined, true);
      if (!t || t.tx_ref !== ref) return null;
      return { externalId: String(t.id), account: ref, amount: Math.round(Number(t.amount) * 100), currency: t.currency, sender: "a test payment", settled: t.status === "successful" };
    },
    async refund({ idem, amount, credit }) {
      await call(`/transactions/${encodeURIComponent(credit)}/refund`, { amount: (amount / 100).toFixed(2), comments: idem });
    },
  };
}
