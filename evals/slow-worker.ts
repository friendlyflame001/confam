/** The normal worker process, with a brain that takes as long to answer as a hosted model does. */
import type { BrainRequest } from "../src/agents/brain.ts";
import { RulesBrain } from "../src/agents/rules.ts";
import { loadConfig } from "../src/core/config.ts";
import { makeDeps } from "../src/engine/boot.ts";
import { Worker } from "../src/engine/worker.ts";
class SlowBrain extends RulesBrain {
  override async next(r: BrainRequest) { await new Promise((ok) => setTimeout(ok, 700 + Math.random() * 600)); return super.next(r); }
}
const worker = new Worker(makeDeps(loadConfig(), { brain: new SlowBrain() }));
process.send?.({ workerId: worker.id });
process.on("SIGTERM", () => void worker.stop().then(() => process.exit(0)));
process.on("disconnect", () => process.exit(0));
await worker.run();
