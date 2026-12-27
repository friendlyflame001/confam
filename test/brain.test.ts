import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { LlmBrain, ResilientBrain } from "../src/agents/llm.ts";
import { RulesBrain } from "../src/agents/rules.ts";
import { MARKETS } from "../src/core/markets.ts";
import { nextTrick } from "../src/demo/thief.ts";
import { lab, sleep } from "./harness.ts";

/** A stand-in model endpoint that speaks the same protocol as a real one. */
async function fakeModel(answer: (n: number, body: any) => { status?: number; delay?: number; message?: object; error?: string }) {
  let calls = 0;
  const s = createServer(async (req, res) => {
    let raw = ""; for await (const c of req) raw += c;
    const a = answer(++calls, JSON.parse(raw));
    if (a.delay) await sleep(a.delay);
    res.writeHead(a.status ?? 200, { "content-type": "application/json" }).end(a.error ?? JSON.stringify({ choices: [{ message: a.message ?? { content: "Hello!" } }] }));
  });
  await new Promise<void>((r) => s.listen(0, r));
  const cfg = { baseUrl: `http://127.0.0.1:${(s.address() as any).port}`, apiKey: "test", model: "fake", fallbackModel: null };
  return { cfg, calls: () => calls, close: () => { s.closeAllConnections(); s.close(); } };
}
const tool = (name: string, args: unknown) => ({ tool_calls: [{ id: "1", type: "function", function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } }] });

test("when the model is down, orders still complete on rules, and the breaker stops calling it", async () => {
  const m = await fakeModel(() => ({ status: 503 }));
  const L = await lab({ brain: new ResilientBrain([new LlmBrain(m.cfg, "fake", 1000)], new RulesBrain()) });
  try {
    const s = await L.shop(), o = await s.order();
    await s.pay(o.pay_account!, o.total); await s.status("dispatched");
    assert.equal(L.shipments(o.id), 1);
    assert.ok(m.calls() <= 4, `the breaker should cut calls off, saw ${m.calls()}`);
  } finally { await L.stop(); m.close(); }
});
test("a hanging model is cut off and the customer still gets an answer", async () => {
  const m = await fakeModel(() => ({ delay: 5000 }));
  const L = await lab({ brain: new ResilientBrain([new LlmBrain(m.cfg, "fake", 200)], new RulesBrain()) });
  try {
    const s = await L.shop(), t0 = Date.now(), st = await s.say("how much is the kaftan?");
    assert.ok(st.messages.some((x) => x.role === "shop"));
    assert.ok(Date.now() - t0 < 3000);
  } finally { await L.stop(); m.close(); }
});
test("broken arguments and refused actions are fed back so the model can correct itself", async () => {
  const seen: string[] = [];
  const m = await fakeModel((n, body) => {
    const last = body.messages.at(-1); if (last.role === "tool") seen.push(last.content);
    return { message: n === 1 ? tool("set_cart", "{not json") : n === 2 ? tool("set_cart", { items: [{ sku: "NOPE", qty: 1 }] }) : n === 3 ? tool("set_cart", { items: [{ sku: "KAF-01", qty: 1 }] }) : tool("reply", { text: "Saved: 1 kaftan, ₦32,000. Where should we deliver?" }) };
  });
  const L = await lab({ brain: new ResilientBrain([new LlmBrain(m.cfg, "fake", 1000)], new RulesBrain()) });
  try {
    const st = await (await L.shop()).say("I want a kaftan");
    assert.match(seen[0]!, /^Invalid/); assert.match(seen[1]!, /not in the catalogue/);
    assert.equal(st.order!.total, 3_200_000);
  } finally { await L.stop(); m.close(); }
});
test("signed tool calls go back exactly as they came, grouped by answer", async () => {
  const bodies: any[] = [];
  const m = await fakeModel((n, body) => {
    bodies.push(body);
    const call = (name: string, args: object, sig?: string) => ({ id: "x", type: "function", function: { name, arguments: JSON.stringify(args) }, ...(sig ? { extra_content: { google: { thought_signature: sig } } } : {}) });
    return { message: n === 1 ? { tool_calls: [call("set_cart", { items: [{ sku: "KAF-01", qty: 1 }] }, "sig-1"), call("set_delivery", { address: "14 Bode Thomas" })] } : tool("reply", { text: "Saved your kaftan." }) };
  });
  const L = await lab({ brain: new ResilientBrain([new LlmBrain(m.cfg, "fake", 1000)], new RulesBrain()) });
  try {
    await (await L.shop()).say("I want a kaftan to 14 Bode Thomas");
    const [asked, ...results] = bodies[1].messages.slice(-3);
    assert.equal(asked.tool_calls.length, 2); assert.equal(results.length, 2);
    assert.equal(asked.tool_calls[0].extra_content.google.thought_signature, "sig-1");
    assert.equal(asked.tool_calls[1].extra_content, undefined);
  } finally { await L.stop(); m.close(); }
});

test("the AI thief says when the day's free limit is the reason it cannot play", async () => {
  const config = (llm: object) => ({ llm, llmTimeoutMs: 1000 }) as any;
  const spent = await fakeModel(() => ({ status: 429, error: "Quota exceeded: requests per day limit" }));
  assert.deepEqual(await nextTrick(config(spent.cfg), MARKETS.us, [], "$74"), { text: null, dailyLimit: true });
  spent.close();
  const down = await fakeModel(() => ({ status: 503 }));
  assert.deepEqual(await nextTrick(config(down.cfg), MARKETS.us, [], "$74"), { text: null, dailyLimit: false });
  down.close();
});
