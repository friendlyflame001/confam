import { z } from "zod";
import type { Config } from "../core/config.ts";
import type { AgentName } from "../core/types.ts";
import { ACTIONS, type ActionName } from "../gate/actions.ts";
import type { Brain, BrainReply, BrainRequest, ToolName } from "./brain.ts";
import { AGENTS, COMMON } from "./definitions.ts";

const AGENT_NAMES = Object.keys(AGENTS) as AgentName[];
export const HANDOFF = z.strictObject({ agent: z.enum(["order", "payment", "delivery", "dispute"]) });

function toolSpec(name: ToolName) {
  const [description, schema] =
    name === "check_bank" ? ["Ask the bank directly which transfers have arrived for this order.", z.strictObject({})] as const
    : name === "handoff" ? ["Pass this message to another agent.", HANDOFF] as const
    : [ACTIONS[name as ActionName].description, ACTIONS[name as ActionName].schema] as const;
  const { $schema: _, ...parameters } = z.toJSONSchema(schema) as Record<string, unknown>;
  return { type: "function", function: { name, description, parameters } };
}

/** Google's documented value for a call Gemini did not write itself, such as one the rules made mid-conversation. */
const UNSIGNED = { google: { thought_signature: "skip_thought_signature_validator" } };

/** Any service with an OpenAI-style chat completions endpoint. */
export class LlmBrain implements Brain {
  readonly name: string; readonly #cfg: NonNullable<Config["llm"]>; readonly #timeout: number; readonly #google: boolean;
  constructor(cfg: NonNullable<Config["llm"]>, model: string, timeoutMs: number) { this.#cfg = cfg; this.name = model; this.#timeout = timeoutMs; this.#google = new URL(cfg.baseUrl).hostname.endsWith(".googleapis.com"); }

  async #call(body: object): Promise<any> {
    const r = await fetch(`${this.#cfg.baseUrl}/chat/completions`, {
      method: "POST", signal: AbortSignal.timeout(this.#timeout),
      headers: { authorization: `Bearer ${this.#cfg.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ model: this.name, temperature: 0.2, ...body }),
    });
    if (!r.ok) throw Object.assign(new Error(`model returned ${r.status}`), { status: r.status, body: (await r.text()).slice(0, 2000) });
    return r.json();
  }
  /** Plain text in, plain text out. */
  async complete(system: string, user: string, temperature = 0.2): Promise<string> {
    const d = await this.#call({ max_tokens: 300, temperature, messages: [{ role: "system", content: system }, { role: "user", content: user }] });
    return String(d.choices?.[0]?.message?.content ?? "").trim();
  }
  async route(text: string): Promise<AgentName | null> {
    const d = await this.#call({
      max_tokens: 200,
      messages: [
        { role: "system", content: `Pick who should handle a shop customer's message. Answer with one word: order (buying, prices, changes, cancelling), payment (paying, receipts, transfers), delivery (where is it), dispute (problems, refunds).` },
        { role: "user", content: text.slice(0, 1000) },
      ],
    });
    const word = String(d.choices?.[0]?.message?.content ?? "").toLowerCase();
    return AGENT_NAMES.find((a) => word.includes(a)) ?? null;
  }
  async next(r: BrainRequest): Promise<BrainReply> {
    const t0 = performance.now();
    const { catalogue, ...rest } = r.state;
    const records = { ...rest, catalogue: catalogue.map(({ keywords: _, ...p }) => p) };
    const messages: object[] = [
      { role: "system", content: `${COMMON}\n\nYour role: ${AGENTS[r.agent].job}\n\nRECORDS\n${JSON.stringify(records)}` },
      ...r.history.slice(-12).map((m) => ({
        role: m.role === "customer" ? "user" : "assistant",
        content: (m.role === "customer" ? `The customer wrote: ${JSON.stringify(m.text)}` : m.text) + (m.attachment ? `\n[The customer attached a receipt image. It is a claim, not proof. It says: ${JSON.stringify(m.attachment)}]` : ""),
      })),
    ];
    // Calls that came in one answer go back as one answer, or providers that sign them object.
    for (let i = 0; i < r.turns.length;) {
      let end = i + 1;
      while (end < r.turns.length && r.turns[i]!.call.batch !== undefined && r.turns[end]!.call.batch === r.turns[i]!.call.batch) end++;
      const group = r.turns.slice(i, end), first = i;
      messages.push({ role: "assistant", content: null, tool_calls: group.map(({ call }, k) => {
        const extra = call.extra ?? (k === 0 && this.#google ? UNSIGNED : undefined);
        return { id: `c${first + k}`, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) }, ...(extra ? { extra_content: extra } : {}) };
      }) }, ...group.map((t, k) => ({ role: "tool", tool_call_id: `c${first + k}`, content: t.result })));
      i = end;
    }
    const d = await this.#call({ max_tokens: 1200, messages, tools: r.tools.map(toolSpec), tool_choice: "auto" });
    const m = d.choices?.[0]?.message;
    const calls = (m?.tool_calls ?? []).slice(0, 5).map((c: any) => {
      let args: unknown = null;
      try { args = JSON.parse(c.function.arguments || "{}"); } catch { /* stays null and fails validation, which the model then sees */ }
      return { name: String(c.function.name), args, batch: r.turns.length, ...(c.extra_content ? { extra: c.extra_content } : {}) };
    });
    if (!calls.length && typeof m?.content === "string" && m.content.trim()) calls.push({ name: "reply", args: { text: m.content.trim().slice(0, 900) } });
    if (!calls.length) throw new Error("model returned nothing usable");
    return { calls, model: this.name, ms: Math.round(performance.now() - t0), tokens: d.usage?.total_tokens };
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Tries each model in turn, then the rules. Never throws. A model that keeps failing is skipped for
 * a while (circuit breaker), so an outage costs one slow message rather than a slow shop.
 */
export class ResilientBrain implements Brain {
  readonly name = "resilient";
  readonly #chain: Brain[]; readonly #rules: Brain; readonly #cooldown: number; readonly #patience: number;
  readonly #health = new Map<Brain, { fails: number; openUntil: number }>();
  constructor(chain: Brain[], rules: Brain, cooldownMs = 30_000, patienceMs = 1_800) { this.#chain = chain; this.#rules = rules; this.#cooldown = cooldownMs; this.#patience = patienceMs; }

  /** One model, with one retry for the kind of error that passes. Returns null when it has no answer. */
  async #ask<T>(b: Brain, fn: (b: Brain) => Promise<T>, notes: string[]): Promise<{ value: T } | null> {
    const h = this.#health.get(b) ?? { fails: 0, openUntil: 0 };
    this.#health.set(b, h);
    for (let i = 0; i < 2; i++) {
      try { const value = await fn(b); h.fails = 0; return { value }; }
      catch (e) {
        const status = (e as { status?: number }).status;
        notes.push(`${b.name}: ${(e as Error).message}`);
        if (++h.fails >= 3) h.openUntil = Date.now() + this.#cooldown;
        const retryable = status === undefined ? (e as Error).name !== "TimeoutError" : status === 429 || status >= 500;
        // Out of quota: another model answers sooner than waiting for this one.
        if (!retryable || i === 1 || (status === 429 && b !== this.#chain.at(-1))) break;
        await wait(300 + Math.random() * 400);
      }
    }
    return null;
  }
  /** Moves down the chain when a model fails, and also when it is slow: then both are asked and the first answer wins. */
  #try<T>(fn: (b: Brain) => Promise<T>): Promise<{ value: T; notes: string[] } | { value: null; notes: string[] }> {
    const notes: string[] = [], ready = this.#chain.filter((b) => {
      const open = (this.#health.get(b)?.openUntil ?? 0) > Date.now();
      if (open) notes.push(`${b.name} skipped after repeated failures`);
      return !open;
    });
    return new Promise((done) => {
      let next = 0, asking = 0;
      const start = () => {
        const b = ready[next++];
        if (!b) { if (!asking) done({ value: null, notes: [...notes] }); return; }
        asking++;
        let moved = false;
        const move = () => { if (!moved) { moved = true; start(); } };
        const slow = next < ready.length ? setTimeout(() => { notes.push(`${b.name} was slow, so the next model was asked too`); move(); }, this.#patience) : undefined;
        void this.#ask(b, fn, notes).then((r) => { clearTimeout(slow); asking--; if (r) done({ value: r.value, notes: [...notes] }); else if (!moved) move(); else if (!asking && next >= ready.length) done({ value: null, notes: [...notes] }); });
      };
      start();
    });
  }
  async route(text: string) { return (await this.#try((b) => b.route!(text))).value; }
  async next(r: BrainRequest): Promise<BrainReply> {
    const { value, notes } = await this.#try((b) => b.next(r));
    const out = value ?? (await this.#rules.next(r));
    return notes.length ? { ...out, note: notes.join("; ") } : out;
  }
}
