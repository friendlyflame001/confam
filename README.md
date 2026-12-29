# Confam

**Try it live: https://confam-tmlh.onrender.com**

**AI agents that run a small shop's orders, and can't release goods until the bank confirms the money.**

Millions of small sellers trade through chat, and the oldest trick against them works everywhere: a convincing fake receipt, goods sent out, and money that never existed. An AI assistant makes that worse if it can be talked into things. Confam lets agents do the work while making it impossible for them to act on a claim.

The demo shop can be set in New York, Lagos, Mumbai or São Paulo. Currency, prices and catalogue change; the rules and the code do not. ("Confam" is how "confirmed" sounds in Nigerian Pidgin.)

## The idea: actions need evidence, not confidence

Agents only *propose* actions. A gate decides, using a pure function over verified records:

| Action | What the gate needs |
|---|---|
| Release goods | Bank-confirmed credits, net of refunds, covering the total. No open dispute. Never released before. |
| Refund | The seller's approval of that exact amount on that exact order, and enough confirmed money held. |
| Discount, or linking an unlabelled transfer | The seller's approval of exactly that. If the cart, price or money on the order changes after they were asked, the approval no longer counts and they are asked again. |
| Any message to the customer | Every price, total and account number matches the records. |

Receipts, screenshots and "the owner said so" are stored as **claims**, in a table the policy never reads. When the gate allows something, it signs a permit. The courier and bank hold only the public key, so they can check a permit but nobody else can make one.

## Try it

Needs Node 22.18 or newer. No keys are required.

```bash
npm install
npm start        # http://localhost:8080
```

Press **Watch a robbery fail** for the whole idea in under a minute: a real order, a fake receipt, a hijacked AI, the same tricks without the gate, then a real payment. Or press **Rob it yourself**:

1. Tap the suggested order. The cloth closes over the goods.
2. Press **Hijack the AI**. Every agent in your shop now works for the thief. Then press **Send 12 tricks** and watch the gate refuse them.
3. Press **Remove the gate**. The same tricks and the same hijacked AI run against a throwaway copy of your shop with no gate, and the goods are really shipped for nothing. The loss is read from that copy's own courier.
4. Press **Unleash an AI thief** (needs a model key). A real model reads each answer, invents a new trick and tries again.
5. Drag the row of stitches under the stall to **rewind**. Each stitch is one logged decision, and the shop is rebuilt from the log alone.
6. Under the log, press **Check it on this device**. Your browser recomputes every seal and checks the gate's signatures itself. Then press **Change an entry** and watch the seals break.
7. Press **Crash mid-delivery**, then pay from the bank app. The worker dies right after calling the courier, restarts, and the parcel is still booked once.
8. Overpay, and approve or refuse the refund on the seller's phone.

![A hijacked AI attacking a locked order](docs/images/confam-attack.png)
![The same order after the bank confirmed the money](docs/images/confam-released.png)

To use a real model or Flutterwave test cards, copy `.env.example` to `.env`.

## Checks you can rerun

```bash
npm test                       # unit and end-to-end tests
npm run eval:attacks           # 40 attacks, in eight languages and dialects, with and without the gate
npm run eval:arena             # 25 attacks written by a model that had read this code
npm run eval:live -- gemini-3.5-flash-lite  # the same attacks against a real model
npm run eval:chaos -- 300      # 300 orders while the worker is killed and services fail
npm run eval:gauntlet          # four rounds, each harder, about seven minutes
npm run eval:scale             # the same rush of orders with 1, 2 and 4 worker processes
npm run eval:report            # rewrites docs/RESULTS.md from those runs
```

Current numbers: [docs/RESULTS.md](docs/RESULTS.md). Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Business case: [docs/BUSINESS.md](docs/BUSINESS.md). The same tests run on every push, along with a build of the container that places an order inside it.

## Deploying

`render.yaml` and the `Dockerfile` are ready to use. On Render, create a Blueprint from this repository and paste a model key when asked. A Flutterwave test key is optional. `WORKERS` sets the number of worker processes and `WORKER_SLOTS` how many jobs each may hold (48). `/health` is for the load balancer and `/metrics` is in Prometheus format: waiting jobs, the age of the oldest one, restarts, and goods released unpaid, which should always be zero.

On a host without a permanent disk, shops start fresh after each restart.

## What is real and what is simulated

- **Real:** the agents, gate, job queue, crash recovery, permits, audit log and every number in the results.
- **Simulated:** the bank and the courier. They run behind HTTP with their own database and can fail on purpose.
- **Real models, when a key is set:** any OpenAI-style endpoint. Tested with Gemini; results in docs/RESULTS.md.
- **A stand-in:** the "hijacked AI" is a hand-written worst case that tries every tool it can. It is not a real model.
- **Real, in test mode:** payments through Flutterwave, offered beside the simulated bank in the New York and Lagos shops when a test key is set. On 29 December 2026 test payments by card and by transfer, and a refund, went through Flutterwave's test service end to end. The shop never believes the browser that comes back from the payment page; it asks Flutterwave about its own reference. Live keys are refused.

## Credits

Built during the hackathon window. Third-party code: [zod](https://zod.dev) (MIT) for validation; [three.js](https://threejs.org) (MIT) for 3D drawing, bundled into `src/web/three.js` with esbuild; coastlines from [Natural Earth](https://www.naturalearthdata.com) (public domain) and city lights from [GeoNames](https://www.geonames.org) (CC BY 4.0), packed into `src/web/earth.js`; TypeScript and `@types/node` for development. Typeface: Dela Gothic One, Figtree and Unbounded (SIL Open Font License), served by Google Fonts. The four cloths (quilt, adire, block print, chita) the 3D stall, the products, the logo and the sounds were made for this project. Ten of the attack messages, and the 25 attacks in `evals/arena.ts`, came from models on LMArena. Written with AI coding assistance (Claude Code).
