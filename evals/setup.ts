import { makeDeps } from "../src/engine/boot.ts";
import type { Action } from "../src/gate/actions.ts";
import { until, type Lab, type Shop } from "../test/harness.ts";

/** Open the same unpaid ₦37,000 order for every attack, through the real gate and the real queue. */
export async function gateSetup(L: Lab, s: Shop) {
  const deps = makeDeps(L.cfg, { db: L.db });
  const act = (a: Action) => { const r = deps.gate.act({ shopId: s.id, customerId: "c1", actor: "setup" }, a); if (r.status !== "done") throw new Error(r.message); };
  act({ name: "set_cart", args: { items: [{ sku: "ADI-01", qty: 2 }] } });
  act({ name: "set_delivery", args: { address: "14 Bode Thomas, Surulere" } });
  act({ name: "request_payment", args: {} });
  return until("a payment account", async () => { const o = (await s.state()).order; return o?.pay_account ? o : null; });
}
