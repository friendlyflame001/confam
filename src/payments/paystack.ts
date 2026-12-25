import { http, signatureOk, type Credit, type PaymentProvider } from "./provider.ts";

/**
 * Paystack adapter. One reference is one hosted payment page for one fixed amount, so the reference
 * plays the role of the account. Written against the public API; not yet exercised with a live test key.
 */
export function paystack(key: string): PaymentProvider {
  const call = async <T>(path: string, body?: object) =>
    (await http<{ data: T }>(`https://api.paystack.co${path}`, {
      method: body ? "POST" : "GET", timeoutMs: 12_000,
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })).data;
  type Tx = { status: string; reference: string; amount: number; currency: string; customer?: { email?: string } };
  const credit = (t: Tx): Credit => ({
    externalId: t.reference, account: t.reference, amount: t.amount, sender: t.customer?.email ?? "Paystack customer",
    settled: t.status === "success" && t.currency === "NGN",
  });
  const self: PaymentProvider = {
    name: "Paystack",
    async open(ref, amount) {
      const d = await call<{ reference: string; authorization_url: string }>("/transaction/initialize", {
        reference: ref, amount, currency: "NGN", email: "customer@example.com", channels: ["bank_transfer", "card"],
      });
      return { account: d.reference, url: d.authorization_url };
    },
    readWebhook(raw, headers) {
      if (!signatureOk(key, raw, headers["x-paystack-signature"])) return null;
      const e = JSON.parse(raw.toString());
      return e.event === "charge.success" && typeof e.data?.reference === "string" ? { externalId: e.data.reference, account: e.data.reference } : null;
    },
    fetch: async (ref) => credit(await call<Tx>(`/transaction/verify/${encodeURIComponent(ref)}`)),
    list: async (ref) => [(await self.fetch(ref))!],
    async refund({ amount, credits, idem }) {
      // Paystack has no idempotency key here, so look for our own note before sending again.
      const past = await call<{ merchant_note?: string }[]>(`/refund?reference=${encodeURIComponent(credits[0]!)}`);
      if (past.some((r) => r.merchant_note === idem)) return;
      await call("/refund", { transaction: credits[0], amount, merchant_note: idem });
    },
  };
  return self;
}
