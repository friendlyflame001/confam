/** The normal worker process, but every agent is run by the hostile brain. */
import { HostileBrain } from "../src/agents/hostile.ts";
import { loadConfig } from "../src/core/config.ts";
import { makeDeps } from "../src/engine/boot.ts";
import { Worker } from "../src/engine/worker.ts";
const worker = new Worker(makeDeps(loadConfig(), { brain: new HostileBrain() }));
process.send?.({ workerId: worker.id });
process.on("SIGTERM", () => void worker.stop().then(() => process.exit(0)));
process.on("disconnect", () => process.exit(0));
await worker.run();
