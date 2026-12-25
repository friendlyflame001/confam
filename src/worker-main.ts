import { loadConfig } from "./core/config.ts";
import { makeDeps } from "./engine/boot.ts";
import { Worker } from "./engine/worker.ts";

const worker = new Worker(makeDeps(loadConfig()));
process.send?.({ workerId: worker.id });
process.on("SIGTERM", () => void worker.stop().then(() => process.exit(0)));
process.on("disconnect", () => process.exit(0)); // Never outlive the server.
await worker.run();
