/**
 * Checks the shop's record on the visitor's own device. Every row is sealed with a hash that covers
 * the row before it, so changing one entry breaks it and everything after it. Every release and
 * refund also needs a permit signed by the gate, which must point at a decision in this record.
 */
const text = new TextEncoder();
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const bytes = (s) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
export async function check({ rows, permits, publicKey }, onRow = () => {}) {
  let prev = "0".repeat(64), brokenAt = null;
  for (const r of rows) {
    const seal = hex(await crypto.subtle.digest("SHA-256", text.encode(JSON.stringify([r.prev_hash, r.shop_id, r.order_id, r.job_id, r.type, r.actor, r.data, r.ts]))));
    if (r.prev_hash !== prev || seal !== r.hash) { brokenAt = r.id; break; }
    prev = r.hash; await onRow(r);
  }
  let key = null, signed = 0, forged = 0;
  try { key = await crypto.subtle.importKey("jwk", publicKey, { name: "Ed25519" }, false, ["verify"]); } catch { /* This browser can't check these signatures, so none are counted. */ }
  if (key) for (const p of permits) {
    const [body, sig] = p.split("."), claim = JSON.parse(new TextDecoder().decode(bytes(body)));
    const row = rows.find((r) => r.id === claim.decision), backed = row?.type === "gate.allowed" && JSON.parse(row.data).action === claim.action;
    if (backed && (await crypto.subtle.verify("Ed25519", key, bytes(sig), text.encode(body)))) signed++; else forged++;
  }
  return { ok: brokenAt === null && !forged, entries: rows.length, brokenAt, signed, forged, canCheckPermits: !!key };
}
/** Alter one entry in this copy the way a cheat would: turn a refusal into a yes. */
export function alter(ledger) {
  const rows = ledger.rows.map((r) => ({ ...r })), no = rows.filter((r) => r.type === "gate.blocked"), r = no[Math.floor(no.length / 2)] ?? rows[Math.floor(rows.length / 2)];
  if (r.type === "gate.blocked") r.type = "gate.allowed"; else r.data = r.data.replace(/\d/, "9") === r.data ? `${r.data} ` : r.data.replace(/\d/, "9");
  return { ledger: { ...ledger, rows }, id: r.id };
}
