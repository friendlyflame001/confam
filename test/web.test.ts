import assert from "node:assert/strict";
import { test } from "node:test";
import { lab } from "./harness.ts";

test("page files are kept for good under an address that follows their content", async () => {
  const L = await lab(), base = L.cfg.baseUrl;
  try {
    const home = await fetch(base), page = await home.text(), at = page.match(/src="(\/v\/\w+\/app\.js)"/)?.[1];
    assert.equal(home.headers.get("cache-control"), "no-cache"); assert.ok(at, "the page should name a versioned script");
    assert.doesNotMatch(page + home.headers.get("content-security-policy"), /googleapis|gstatic/);
    for (const [, file] of page.matchAll(/(?:href|src)="(\/v\/[^"]+)"/g)) {
      const r = await fetch(base + file); await r.arrayBuffer();
      assert.equal(r.status, 200, file); assert.match(r.headers.get("cache-control")!, /immutable/, file);
    }
    // A page opened before an update still gets its files, but may not keep them.
    const old = await fetch(`${base}/v/abcdef/app.js`); await old.arrayBuffer();
    assert.equal(old.status, 200); assert.equal(old.headers.get("cache-control"), "no-cache");
    for (const bad of ["/v/abcdef/../../server.ts", "/v/abcdef/nope.js", "/v/abcdef/%2e%2e/server.ts"]) { const r = await fetch(base + bad); await r.arrayBuffer(); assert.equal(r.status, 404, bad); }
  } finally { await L.stop(); }
});
test("an open page is sent what changed, once, and is told when the agents finish", async () => {
  const L = await lab(), stop = new AbortController();
  try {
    const s = await L.shop(), got: any[] = [], start = (await s.state()).events.at(-1)?.id ?? 0;
    const r = await fetch(`${L.cfg.baseUrl}/api/stream?after=${start}`, { headers: { authorization: `Bearer ${s.seller}` }, signal: stop.signal });
    void (async () => { let text = ""; for await (const c of r.body!.pipeThrough(new TextDecoderStream())) { const p = (text += c).split("\n\n"); text = p.pop()!; for (const x of p) if (x.startsWith("data: ")) got.push(JSON.parse(x.slice(6))); } })().catch(() => {});
    await s.say("How much is the kaftan?");
    for (let i = 0; i < 60 && !(got.at(-1)?.busy === false && got.at(-1).messages.some((m: any) => m.role === "shop")); i++) await new Promise((ok) => setTimeout(ok, 50));
    const last = got.at(-1); assert.equal(last.busy, false); assert.ok(last.messages.some((m: any) => m.role === "shop"));
    const ids = got.flatMap((g) => g.events.map((e: any) => e.id)); assert.ok(ids.length); assert.deepEqual(ids, [...new Set(ids)].sort((a, b) => a - b));
    assert.ok(got.every((g, i) => !i || g.now >= got[i - 1].now));
    const refused = await fetch(`${L.cfg.baseUrl}/api/stream`, { headers: { authorization: `Bearer ${s.customer}` } }); assert.equal(refused.status, 403); await refused.arrayBuffer();
  } finally { stop.abort(); await L.stop(); }
});
