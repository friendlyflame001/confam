# Who pays, how much, and why

## The problem

Sellers who take orders in chat and money by bank transfer have one weak moment: deciding whether the money really came. Payment companies in India describe the same trick, a doctored confirmation sent when no payment was made, with the seller [releasing the goods before checking their own records](https://razorpay.com/learn/fake-payment-screenshot-scam/). Reporting from Nigeria describes [fake bank alerts](https://www.pulse.ng/story/fake-bank-alerts-2025070711330123130) used the same way.

AI is about to answer those chats. Meta has already launched [Business AI inside WhatsApp Business for small businesses in India](https://about.fb.com/news/2026/05/introducing-business-ai-on-whatsapp-for-small-businesses-in-india/). An assistant that can be talked into things turns one careless moment into an open door.

We found no reliable figure for how much sellers lose to this, so we don't quote one.

## What a seller gets

- Orders taken, paid for and handed to the courier without the seller watching the phone.
- Goods that cannot leave on a promise, a screenshot or a clever message.
- Only the decisions that need a person: refunds, discounts and unlabelled transfers.

## What it costs to run

Measured, not estimated: four complete orders on Gemini 3.5 Flash-Lite, in English and Portuguese, used 27,929 tokens, or about 7,000 each. Listed prices are [$0.30 per million tokens in and $2.50 out](https://vercel.com/ai-gateway/models/gemini-3.5-flash-lite). Even if every token were billed at the higher rate, **an order costs under 2 US cents**. Four orders is a small sample, so treat this as a guide.

One worker process on a 4-core machine took over 600 orders a minute in our test ([results](RESULTS.md)). For a small shop, the model is the main running cost, not the servers.

## Proposed pricing

These are our proposals. No customer has been asked to pay yet.

| Plan | Price | For |
|---|---|---|
| Starter | Free, 30 orders a month | Trying it on real orders |
| Shop | $12 a month, 500 orders | A seller working alone. At most $9 of model cost at full use, and that is the ceiling |
| Gate API | Per checked action | Payment companies and chat platforms that already have an assistant and need it to be safe |

For comparison, Wati, a WhatsApp inbox and automation tool, is listed at [about $59 to $69 a month](https://www.eesel.ai/blog/wati-pricing) for its entry plan, before message fees.

## Why the Gate API matters most

Winning sellers one by one is slow. Payment companies already have the sellers, the confirmed-payment events that the gate needs, and a reason to care. For them Confam is not another chatbot: it is the check that sits between any assistant and the money, whichever model they use.

## What has to be true, and how we would find out

| Question | First test |
|---|---|
| Will sellers let an agent take orders? | Ten shops, two weeks, with the seller approving every release at first |
| Does it save real losses? | Count claimed payments that the bank never confirmed |
| Will a payment company integrate it? | One pilot using their test mode. A Flutterwave test-mode adapter is written but not yet tested against the live service |

## What is missing before real money

A chat channel such as WhatsApp, a live payment provider, a real courier, sign-in for sellers, and a legal review of data and refunds in each country.
