import { createHmac, timingSafeEqual } from "node:crypto";
import type { Minor } from "../core/types.ts";

/** What the bank itself reports about one incoming transfer. */
export interface Credit { externalId: string; account: string; amount: Minor; sender: string; settled: boolean }
/** Our own references for card payments. Bank accounts are digits, so the two can never be confused. */
export const CARD_REF = /^cfm_ord_\w+_[0-9a-f]{12}$/;
export interface PaymentProvider {
  readonly name: string;
  /** Open an account for the customer to pay into. Repeating the same `ref` returns the same one. */
  open(ref: string): Promise<{ account: string }>;
  /** Check the signature and return which transfer it is about. The body is a hint, never evidence. */
  readWebhook(raw: Buffer, headers: Record<string, string | string[] | undefined>): { externalId: string; account: string } | null;
  fetch(externalId: string): Promise<Credit | null>;
  list(account: string): Promise<Credit[]>;
  refund(r: { idem: string; permit: string; amount: Minor }): Promise<void>;
}
export const hmac512 = (secret: string, body: Buffer | string) => createHmac("sha512", secret).update(body).digest("hex");
export function signatureOk(secret: string, raw: Buffer, given: unknown): boolean {
  if (typeof given !== "string") return false;
  const a = Buffer.from(hmac512(secret, raw)), b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}
export async function http<T>(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(init.timeoutMs ?? 6000) });
  if (!r.ok) throw new Error(`${init.method ?? "GET"} ${new URL(url).pathname} returned ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return (await r.json()) as T;
}
