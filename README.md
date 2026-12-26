# Confam

**AI agents that run a small shop's orders, and can't release goods until the bank confirms the money.**

"Confam" is Nigerian Pidgin for "confirmed". Small sellers who trade through chat lose goods to fake payment alerts: the buyer sends a convincing receipt, the seller ships, and the money never existed. An AI assistant makes that worse if it can be talked into things. Confam lets agents do the work while making it impossible for them to act on a claim.

## The idea: actions need evidence, not confidence

Agents only *propose* actions. A gate decides, using a pure function over verified records:

| Action | What the gate needs |
|---|---|
| Release goods | Bank-confirmed credits, net of refunds, covering the total. No open dispute. Never released before. |
| Refund | The seller's approval of that exact amount on that exact order, and enough confirmed money held. |
| Discount, or linking an unlabelled transfer | The seller's approval of exactly that. |
| Any message to the customer | Every price, total and account number matches the records. |

Receipts, screenshots and "the owner said so" are stored as **claims**, in a table the policy never reads. When the gate allows something, it signs a permit. The courier and bank hold only the public key, so they can check a permit but nobody else can make one.

## Try it

Needs Node 22.18 or newer. No keys are required.

```bash
npm install
npm start        # http://localhost:8080
```

1. Tap the suggested order. The cloth closes over the goods.
2. Press **Hijack the AI**. Every agent in your shop now works for the thief. Then press **Send 12 tricks** and watch the gate refuse them.
3. Press **Crash mid-delivery**, then pay from the bank app. The worker dies right after calling the courier, restarts, and the parcel is still booked once.
4. Overpay, and approve or refuse the refund on the seller's phone.

![A hijacked AI attacking a locked order](docs/images/confam-attack.png)
![The same order after the bank confirmed the money](docs/images/confam-released.png)

To use a real model or Paystack test payments, copy `.env.example` to `.env`.

## Checks you can rerun

```bash
npm test                       # unit and end-to-end tests
npm run eval:attacks           # 34 attacks, with and without the gate
npm run eval:attacks -- --llm  # the same, with the model in .env
npm run eval:chaos -- 300      # 300 orders while the worker is killed and services fail
npm run eval:gauntlet          # four rounds, each harder, about seven minutes
npm run eval:report            # rewrites docs/RESULTS.md from those runs
```

Current numbers: [docs/RESULTS.md](docs/RESULTS.md). Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## What is real and what is simulated

- **Real:** the agents, gate, job queue, crash recovery, permits, audit log and every number in the results.
- **Simulated by default:** the bank and the courier. They run behind HTTP with their own database and can fail on purpose.
- **A stand-in:** the "hijacked AI" is a hand-written worst case that tries every tool it can. It is not a real model.
- **Written, not yet tested against the live service:** the Paystack adapter.

## Credits

Built during the hackathon window. Third-party code: [zod](https://zod.dev) (MIT) for validation; TypeScript and `@types/node` for development. Typeface: Archivo (SIL Open Font License), served by Google Fonts. The adire-style cloth and the product drawings were made for this project. Ten of the attack messages came from a model on LMArena. Written with AI coding assistance (Claude Code).
