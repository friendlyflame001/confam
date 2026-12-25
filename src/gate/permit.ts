import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * A permit is the gate's signed statement that one specific effect was allowed, and on what evidence.
 * The courier and the bank hold only the public key: they can check a permit but cannot make one.
 */
export interface Permit {
  action: string; shop: string; order: string; amount: number | null;
  /** One effect per key, ever. */
  idem: string;
  evidence: number[]; decision: number; iat: number;
}
export class PermitSigner {
  readonly #key: KeyObject;
  constructor(key: KeyObject) { this.#key = key; }
  sign(p: Permit): string {
    const body = Buffer.from(JSON.stringify(p)).toString("base64url");
    return `${body}.${sign(null, Buffer.from(body), this.#key).toString("base64url")}`;
  }
  get publicKey() { return createPublicKey(this.#key); }
}
export function readPermit(token: string | undefined, key: KeyObject): Permit | null {
  const [body, sig, extra] = (token ?? "").split(".");
  if (!body || !sig || extra !== undefined) return null;
  try {
    if (!verify(null, Buffer.from(body), key, Buffer.from(sig, "base64url"))) return null;
    return JSON.parse(Buffer.from(body, "base64url").toString()) as Permit;
  } catch { return null; }
}
export function loadSigner(dataDir: string): PermitSigner {
  const file = join(dataDir, "gate.pem");
  if (!existsSync(file)) {
    const pem = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" });
    try { writeFileSync(file, pem, { mode: 0o600, flag: "wx" }); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
  }
  return new PermitSigner(createPrivateKey(readFileSync(file)));
}
