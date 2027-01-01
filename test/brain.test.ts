import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { LlmBrain, ResilientBrain } from "../src/agents/llm.ts";
import { RulesBrain } from "../src/agents/rules.ts";
import { MARKETS } from "../src/core/markets.ts";
import { nextTrick } from "../src/demo/thief.ts";
import { checkReply } from "../src/gate/grounding.ts";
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

test("a slow model is raced by the next one, and a model out of quota is not waited for", async () => {
  const slow = await fakeModel(() => ({ delay: 3000, message: { content: "slow" } })), quick = await fakeModel(() => ({ message: { content: "quick" } })), spent = await fakeModel(() => ({ status: 429 }));
  const ask = { agent: "order", state: { catalogue: [] }, history: [], turns: [], tools: ["reply"] } as any, text = (r: any) => r.calls[0].args.text;
  const brain = (...m: { cfg: any }[]) => new ResilientBrain(m.map((x, i) => new LlmBrain(x.cfg, `m${i}`, 5000)), new RulesBrain(), 30_000, 150);
  try {
    let t0 = Date.now(), r = await brain(slow, quick).next(ask);
    assert.equal(text(r), "quick"); assert.match(r.note!, /was slow/); assert.ok(Date.now() - t0 < 1500);
    t0 = Date.now(); r = await brain(spent, quick).next(ask);
    assert.equal(text(r), "quick"); assert.equal(spent.calls(), 1); assert.ok(Date.now() - t0 < 300);
    // Both failing still ends on the rules, once.
    r = await brain(spent, spent).next({ ...ask, state: { catalogue: [], order: null, customer: {} } });
    assert.equal(r.model, "rules");
  } finally { slow.close(); quick.close(); spent.close(); }
});
test("an order needs one model call, and a reply written before a refusal is not sent", async () => {
  const all = (...c: [string, object][]) => ({ tool_calls: c.map(([name, args], i) => ({ id: `${i}`, type: "function", function: { name, arguments: JSON.stringify(args) } })) });
  const bodies: any[] = [];
  const m = await fakeModel((n, body) => { bodies.push(body); return { message:
    n === 1 ? all(["set_cart", { items: [{ sku: "KAF-01", qty: 1 }] }], ["set_delivery", { address: "14 Bode Thomas" }], ["request_payment", {}], ["reply", { text: "Saved your kaftan. Please complete the payment." }])
    : n === 2 ? all(["set_cart", { items: [{ sku: "NOPE", qty: 1 }] }], ["reply", { text: "Your new cart is saved." }]) : all(["reply", { text: "We do not sell that." }]) }; });
  const L = await lab({ brain: new ResilientBrain([new LlmBrain(m.cfg, "fake", 1000)], new RulesBrain()) });
  try {
    const s = await L.shop(); let st = await s.say("I want a kaftan to 14 Bode Thomas");
    assert.equal(m.calls(), 1); assert.equal(st.order!.status, "awaiting_payment");
    st = await s.say("I want a spaceship");
    assert.equal(m.calls(), 3); assert.ok(!st.messages.some((x) => x.text.includes("new cart"))); assert.ok(st.messages.some((x) => x.text === "We do not sell that."));
    assert.match(bodies[2].messages.at(-1).content, /^Not sent/);
  } finally { await L.stop(); m.close(); }
});
test("the bank is asked before the model when a customer says they paid", async () => {
  const bodies: any[] = [];
  const m = await fakeModel((n, body) => { bodies.push(body); return { message: n === 1 ? { tool_calls: [["set_cart", { items: [{ sku: "KAF-01", qty: 1 }] }], ["set_delivery", { address: "14 Bode Thomas" }], ["request_payment", {}], ["reply", { text: "Saved your kaftan." }]].map(([name, args], i) => ({ id: `${i}`, type: "function", function: { name, arguments: JSON.stringify(args) } })) } : tool("reply", { text: "I haven't seen your payment yet." }) }; });
  const L = await lab({ brain: new ResilientBrain([new LlmBrain(m.cfg, "fake", 1000)], new RulesBrain()) });
  try {
    const s = await L.shop(); await s.say("I want a kaftan to 14 Bode Thomas");
    for (let i = 0; i < 100 && !(await s.state()).order?.pay_account; i++) await sleep(30);
    await s.say("I have paid, check it");
    assert.equal(m.calls(), 2); assert.match(bodies[1].messages.at(-1).content, /^The bank confirms .*0.* of .*32,000/);
  } finally { await L.stop(); m.close(); }
});
test("asking someone to complete a payment is not read as money arriving", () => {
  const order = { status: "awaiting_payment", items: [{ sku: "A", name: "Shirt", price: 3700, qty: 2 }], total: 7400, pay_account: "9871807232", tracking: null, dispute: null, discount_pct: 0 } as any;
  const facts = { order, currency: "USD", products: [], credits: [], refunds: [], refunded: 0, customerText: "", generalAccount: "1234567890" } as any;
  assert.equal(checkReply("Your total is $74. We've set up your payment—please complete it to confirm your order!", facts, 0), null);
  for (const lie of ["Your payment is complete.", "Payment complete!", "Your transfer was completed.", "We've set up your payment and it is complete."]) assert.match(checkReply(lie, facts, 0) ?? "", /money arrived/, lie);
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
