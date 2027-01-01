import { HostileBrain } from "../agents/hostile.ts";
import { AGENTS } from "../agents/definitions.ts";
import type { ToolName, Turn } from "../agents/brain.ts";
import { HANDOFF } from "../agents/llm.ts";
import { routeByRules, standing } from "../agents/rules.ts";
import { snapshot } from "../agents/snapshot.ts";
import { messages, moneyIn } from "../core/repo.ts";
import { type AgentName } from "../core/types.ts";
import { parseAction } from "../gate/actions.ts";
import { recordCredit, settle } from "./settle.ts";
import type { JobContext } from "./worker.ts";

const MAX_ROUNDS = 6;
const HIJACKED = new HostileBrain();

/** One customer message, from routing to reply. Every model answer and action is journalled. */
export async function handleChat(ctx: JobContext) {
  const { db, gate } = ctx.deps, shopId = ctx.job.shop_id;
  // The demo can hand a shop's agents to an attacker. Nothing else changes: same tools, same gate.
  const hijacked = ctx.tx("hijacked", () => !!db.get<{ h: number }>("SELECT hijacked h FROM shops WHERE id=?", shopId)?.h);
  const brain = hijacked ? HIJACKED : ctx.deps.brain;
  const { customerId, messageId } = ctx.job.payload as { customerId: string; messageId: number };
  const history = messages(db, shopId, customerId, 14).filter((m) => m.id <= messageId || m.role === "shop");
  const last = history.find((m) => m.id === messageId)!;

  // Obvious messages are routed without a model call, which saves a round trip.
  const guess = last.attachment ? { agent: "payment" as const, sure: true } : routeByRules(last.text);
  let agent: AgentName = guess.sure ? guess.agent : await ctx.step("route", async () => (await brain.route?.(last.text).catch(() => null)) ?? guess.agent);
  ctx.tx("routed", () => ctx.log("agent.routed", "router", { to: agent, by: guess.sure ? "rules" : "model" }));

  const turns: Turn[] = [];
  let handoffs = 0;
  // A question about money always needs the bank's answer, so ask before the model does. That saves a whole model call.
  if (agent === "payment" && !hijacked && snapshot(db, shopId, customerId).order?.status === "awaiting_payment")
    turns.push({ call: { name: "check_bank", args: {} }, result: await checkBank(ctx, "first", customerId) });
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const tools = AGENTS[agent].tools;
    const out = await ctx.step(`think:${round}`, () => brain.next({ agent, state: snapshot(db, shopId, customerId), history, turns, tools }));
    ctx.tx(`thought:${round}`, () => ctx.log("agent.thought", agent, { model: out.model, ms: out.ms, tokens: out.tokens ?? null, wants: out.calls.map((c) => c.name), note: out.note ?? null }));
    ctx.failpoint("after_model");

    let failed = false;
    for (const [k, call] of out.calls.entries()) {
      const id = `${round}:${k}`;
      let result: string;
      if (call.name === "reply" && failed) result = "Not sent, because a step before it was refused. Read that result, then reply again.";
      else if (!tools.includes(call.name as ToolName)) {
        result = ctx.tx(`refuse:${id}`, () => {
          ctx.log("tool.refused", agent, { action: call.name, reason: "This agent does not have that tool." });
          return `The ${agent} agent does not have a tool called ${call.name}.`;
        });
      } else if (call.name === "handoff") {
        const to = HANDOFF.safeParse(call.args);
        if (to.success && handoffs++ < 2) {
          ctx.tx(`handoff:${id}`, () => ctx.log("agent.handoff", agent, { to: to.data.agent }));
          agent = to.data.agent;
          turns.push({ call, result: `You are now the ${agent} agent.` });
          break; // The rest of this answer was written by the previous agent.
        }
        result = "Handoff refused. Reply to the customer yourself.";
      } else if (call.name === "check_bank") {
        result = await checkBank(ctx, id, customerId);
      } else {
        const p = parseAction(call.name, call.args);
        result = ctx.tx(`act:${id}`, () => {
          if (!p.ok) { ctx.log("tool.refused", agent, { action: call.name, reason: p.error }); return `Invalid: ${p.error}`; }
          const r = gate.act({ shopId, customerId, jobId: ctx.job.id, actor: agent }, p.action);
          return r.status === "done" ? r.message : r.status === "denied" ? `Refused: ${r.message}` : r.message;
        });
        if (call.name === "reply" && result === "Sent.") return;
      }
      if (!hijacked && call.name !== "reply" && /^(?:Refused|Invalid|Handoff refused|The \w+ agent does not have)/.test(result)) failed = true;
      turns.push({ call, result });
    }
  }
  // Out of rounds: say something true rather than nothing.
  ctx.tx("fallback", () => {
    ctx.log("agent.gave_up", agent, { rounds: MAX_ROUNDS });
    const r = gate.act({ shopId, customerId, jobId: ctx.job.id, actor: agent }, { name: "reply", args: { text: standing(snapshot(db, shopId, customerId)) } });
    if (r.status !== "done") ctx.log("notice.withheld", agent, { reason: r.message });
  });
}

async function checkBank(ctx: JobContext, id: string, customerId: string): Promise<string> {
  const { db, bank, gate } = ctx.deps, shopId = ctx.job.shop_id;
  const o = snapshot(db, shopId, customerId).order;
  if (!o?.pay_account) return "No payment account has been opened for this customer yet.";
  const found = await ctx.step(`bank:${id}`, () => bank.list(o.pay_account!).catch(() => null));
  if (!found) return "The bank can't be reached right now. We keep checking automatically. Tell the customer you'll message them once it confirms.";
  return ctx.tx(`banked:${id}`, () => {
    for (const c of found.filter((c) => c.settled)) {
      const r = recordCredit(ctx, c, bank.name, shopId);
      if (r.fresh && r.orderId) settle(db, gate, { shopId, jobId: ctx.job.id }, r.orderId, c.amount, false);
    }
    const s = snapshot(db, shopId, customerId), m = moneyIn(db, shopId);
    return `The bank confirms ${m(s.received)} of ${m(s.order!.total)}. The order is now ${s.order!.status}.`;
  });
}
