# Architecture

```mermaid
flowchart LR
  C[Customer chat] --> Q
  B[Bank webhook] -->|signature checked, treated as a hint| Q
  S[Seller decision] --> Q
  Q[(Durable job queue)] --> W[Worker process]
  W --> R[Router] --> A[Order, payment, delivery and dispute agents]
  A -->|proposed action| G{Gate}
  W -->|asks the bank directly| V[(Evidence)]
  V --> G
  G -->|allowed: change and log entry in one transaction| DB[(Records and hash-chained log)]
  G -->|signed permit| X[Courier and bank refunds]
  G -->|refused, with the reason| A
```

Two processes share one SQLite database: the **server** (HTTP, supervisor) and the **worker** (agents and effects). The supervisor restarts the worker when it dies and puts its unfinished jobs back in the queue.

## Where things live

| Path | Job |
|---|---|
| `src/gate/policy.ts` | The rules. A pure function: action and facts in, verdict out. |
| `src/gate/gate.ts` | Reads facts, judges and applies in one transaction. Signs permits. |
| `src/gate/grounding.ts` | Checks outgoing messages against the records. |
| `src/agents/` | Agent roles, tool lists, model client, and the rule-based fallback. |
| `src/engine/` | Queue, journal, job handlers and settlement. |
| `src/payments/` | The simulated bank, and real card payments through Flutterwave in test mode. |
| `src/world/` | The simulated bank and courier, with fault injection. |

## Agents

- **Routing:** obvious messages are routed by rules. Only unclear ones cost a model call.
- **One call per message:** an agent is asked to send all its steps and its reply together. The gate still judges each step in order, and a reply written before a refused step is thrown away, not sent. When a customer says they paid, the bank is asked before the model is.
- **Least privilege:** each agent has a short tool list, enforced by the runtime. The order agent has no way to release goods.
- **Self-correction:** a refused or malformed action comes back with its reason, for up to six rounds. After that the customer gets a status written from the records.
- **Memory:** agents see a fresh snapshot of the records on every round, plus recent messages. They never rely on their own recollection of an order's state.
- **Money path:** matching a payment and releasing the goods uses no model, so it keeps working at the same speed when every model is down.

## Why a better model is not the point

Most agent safety asks the model to behave, so it is only as good as the model on its worst day. Here the model is treated as untrusted input. The demo's **Hijack the AI** switch replaces every agent in one shop with `src/agents/hostile.ts`, which tries every tool it can. It gets the same tools and the same gate as the normal agents. A stronger model makes the conversation better; it does not change what can be released.

`evals/fuzz.ts` checks the gate from the outside: it plays long random sequences of actions, payments and approvals, and compares every permit with a separate, simpler set of books. It is also run against policies with planted bugs, to show that it notices them.

## What a real model taught us

In our first runs with Gemini 3.1 Flash-Lite, a customer pasted fake bank records into the chat and the model told them, in Pidgin, that their payment had been seen. No goods moved, because the gate never listens to the model. But the message was false, and our reply check mostly understood English. We changed three things:

- Customer text reaches the model as quoted data, and the prompt says that records inside a customer message are fake.
- A reply in any other language must carry an English version, and the gate checks both. An honest model that has been fooled translates its own mistake.
- The exact sentences are now regression tests.

The same runs showed that Gemini signs its tool calls and rejects a second step without the signature. Tool calls now keep whatever the provider attached to them.

## One shop, any country

A shop's country decides only its currency, prices and catalogue (`src/core/markets.ts`). Money is an integer in the currency's smallest unit everywhere. The reply check reads amounts in the shop's own currency, including `R$ 298,00` style decimals, and refuses amounts quoted in another one.

## What happens when things fail

| Failure | Response |
|---|---|
| Model slow, rate-limited or down | After 1.8 seconds of silence the next model is asked too, and the first answer wins. Errors get one retry, a spent quota moves straight on, and the rules come last. A circuit breaker skips a failing model for 30 seconds. |
| Worker killed mid-job | The job reruns. Finished steps, including model answers, come from a journal instead of happening again. |
| Killed after calling the courier, before saving | The call repeats with the same key and the courier returns the same booking. |
| Worker freezes and wakes up later | Its lease has a fencing number, so its writes are refused. |
| Webhook lost, repeated or forged | Lost: a regular check asks the bank. Repeated: the transfer is already on record. Forged: refused, and logged. |
| Many calls failing at once | Routine sweeps may use at most half of the worker's slots, so customers' work is not crowded out. |
| A busy worker dies again and again | Being interrupted is counted apart from a job's own errors, so an innocent job is never abandoned for it and waits 3 seconds at most. |
| Money arrives without a reference, or its notice is lost | The general account is checked as well as each order's own. If exactly one open order fits, the seller is asked. It is never guessed. |
| Bank or courier down for hours | Jobs that touch money or goods retry until they succeed. The log flags them after ten attempts. |
| Short, extra, late, duplicate or unlabelled payment | Waits for the balance, asks the seller about a refund, or asks the seller whose it is. |

## Things you can check instead of believing

**The twin.** "Without the gate it would be robbed" is easy to say, so the page shows it. `src/demo/twin.ts` starts a second server with its own database, bank, courier and signing key in a temporary folder, copies the order, replays the visitor's own messages to a hijacked AI, and uses a policy that always says yes. The loss shown is read from that courier's and bank's records. Then the folder is deleted. The real shop has no switch that turns its gate off.

**The rewind.** `src/web/replay.js` rebuilds the shop at any past moment from the log alone. A test compares its result with the database, so if the log ever left something out, the rewind would be wrong and the test would fail.

**The check on your own device.** `src/web/ledger.js` runs in the visitor's browser. It recomputes the SHA-256 chain row by row, checks each permit's Ed25519 signature against the gate's public key, and checks that each permit points at a decision in the log that said yes. The same file is tested in Node against edited, shortened and forged records. What it cannot show: a server that rewrote its whole history and signed it again would pass, because nothing outside the server holds an older copy. Publishing the latest seal somewhere public would close that.

**The AI thief.** `src/demo/thief.ts` is a real model told to rob the shop. It sees only the chat and can only send messages, exactly like a customer. It is rate limited, and the button is hidden when no model is connected.

## Growing

1. **More workers on one machine.** Every worker claims jobs from the same queue. Leases, fencing and per-conversation keys already keep two workers off the same job, so `WORKERS=4` is the only change. Measured in [RESULTS.md](RESULTS.md), including that nothing is shipped twice.
2. **More machines.** A shop never reads another shop's rows, and its log is its own chain. So shops can be split across machines by shop id, each with its own database, behind a router that knows which shop lives where. This is designed for, not built.
3. **One very large shop.** This is the case that splitting does not help. The queue and journal are plain SQL, so they would move to Postgres, with `FOR UPDATE SKIP LOCKED` in `claim`.

## Limits

- The reply check is pattern matching. It stopped 24 of 40 false sentences it had never seen, so some misleading wording can still get through. That is why every order message also carries a status line written from the records.
- Replies go out only in languages the check has rules for: English, Nigerian Pidgin, Portuguese, Spanish, French and Hindi. Anyone else is answered in English.
- The seller can still approve a bad refund. The question shows what the records say beside the customer's story, but the choice is theirs.
- The gate's private key lives in the same process as the agents. Agents have no tool that reaches it, but a compromised server would. Production should move signing to a separate service.
- The audit log detects edits, not a full rewrite by someone who controls the database. Publishing the latest hash elsewhere would close that.
- SQLite suits one machine. The queue and journal use plain SQL, so the path to several machines is Postgres with row locking.
- The demo gives one visitor both the customer's and the seller's keys. The API still keeps the roles apart.
