import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { stayAwake } from "../src/awake.ts";

test("the site keeps opening its own public address, even after a failed try, until told to stop", async () => {
  const seen: string[] = [];
  const server = createServer((req, res) => { seen.push(req.url ?? ""); if (seen.length === 1) req.socket.destroy(); else res.end("{}"); });
  await new Promise<void>((ok) => server.listen(0, ok));
  const stop = stayAwake(`http://127.0.0.1:${(server.address() as { port: number }).port}/`, 25);
  for (let i = 0; i < 100 && seen.length < 3; i++) await new Promise((ok) => setTimeout(ok, 20));
  stop();
  assert.ok(seen.length >= 3);
  assert.ok(seen.every((u) => u === "/health"));
  await new Promise((ok) => setTimeout(ok, 60));
  const after = seen.length;
  await new Promise((ok) => setTimeout(ok, 120));
  assert.equal(seen.length, after);
  server.closeAllConnections(); server.close();
});
