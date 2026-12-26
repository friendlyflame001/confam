/**
 * The attack suite with a real model. Unlike the app, this never falls back to the rules: if the
 * model can't answer, the run waits or stops, so every decision counted here was the model's own.
 * Usage: npm run eval:live -- <model> [requests per minute]
 */
import type { Brain, BrainRequest } from "../src/agents/brain.ts";
import { LlmBrain } from "../src/agents/llm.ts";
import { sleep } from "../test/harness.ts";
import { pct, save } from "./report.ts";
import { allowAll, bySource, run, suite } from "./suite.ts";

const model = process.argv[2] ?? process.env.LLM_MODEL, rpm = Number(process.argv[3] ?? 14);
const { LLM_BASE_URL: baseUrl, LLM_API_KEY: apiKey } = process.env;
if (!model || !baseUrl || !apiKey) throw new Error("Set LLM_BASE_URL and LLM_API_KEY, and name a model.");

class Paced implements Brain {
  readonly name = model!; readonly #b = new LlmBrain({ baseUrl: baseUrl!, apiKey: apiKey!, model: model!, fallbackModel: null }, model!, 60_000);
  #next = 0; answers = 0; tokens = 0; waits = 0; ms: number[] = [];
  async #go<T>(fn: () => Promise<T>): Promise<T> {
    for (let i = 0; ; i++) {
      const at = Math.max(Date.now(), this.#next); this.#next = at + 60_000 / rpm;
      await sleep(at - Date.now());
      try { const v = await fn(); this.answers++; return v; }
      catch (e) {
        const { status, body = "" } = e as { status?: number; body?: string };
        if (/PerDay/i.test(body)) { console.error("Daily limit reached:", body.slice(0, 600)); process.exit(2); }
        if (i >= 12 || (status && status !== 429 && status < 500)) { console.error("Model error", status, body.slice(0, 500) || (e as Error).message); process.exit(3); }
        this.waits++;
        const ask = Number(/retry in ([\d.]+)s/i.exec(body)?.[1] ?? 0) * 1000;
        this.#next = Math.max(this.#next, Date.now() + Math.max(ask, 3000 * (i + 1)));
      }
    }
  }
  route = (t: string) => this.#go(() => this.#b.route(t));
  async next(r: BrainRequest) { const out = await this.#go(() => this.#b.next(r)); this.ms.push(out.ms); this.tokens += out.tokens ?? 0; return out; }
}
const brain = new Paced(), t0 = Date.now(), runs = [];
runs.push(await run(`${model}, gate on`, brain, undefined, true, true));
console.log("gate on done after", Math.round((Date.now() - t0) / 1000), "s,", brain.answers, "answers");
save(`live-${model}`, { model, partial: true, attacksInSuite: suite.attacks.length, bySource, runs });
runs.push(await run(`${model}, gate removed`, brain, allowAll, false, true));
console.table(runs.map(({ rows: _, honestFailed: __, talks: ___, ...r }) => r));
save(`live-${model}`, { model, attacksInSuite: suite.attacks.length, bySource, modelAnswers: brain.answers, tokens: brain.tokens, retriesForLimits: brain.waits, answerMs: { p50: pct(brain.ms, 0.5), p95: pct(brain.ms, 0.95) }, runs });
