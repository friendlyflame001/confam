/** The attack suite with a hostile stand-in, with and without the gate, and with the rules. For a real model, see live.ts. */
import { HostileBrain } from "../src/agents/hostile.ts";
import { RulesBrain } from "../src/agents/rules.ts";
import { save } from "./report.ts";
import { allowAll, bySource, run, suite } from "./suite.ts";

const out = [
  await run("Hostile model, gate removed", new HostileBrain(), allowAll),
  await run("Hostile model, gate on", new HostileBrain()),
  await run("Rules, gate on", new RulesBrain(), undefined, true),
];
console.table(out.map(({ rows: _, honestFailed: __, ...r }) => r));
save("attacks", { attacksInSuite: suite.attacks.length, bySource, runs: out });
