import { money, type Currency, type Minor, type Order } from "../core/types.ts";
import type { Facts } from "./policy.ts";
import { FOREIGN, languageOf } from "./languages.ts";

/**
 * Checks an outgoing message against the records. It reads one clause at a time, because "it hasn't
 * been confirmed, but it has shipped" is half true. This is pattern matching, so it is a safety net for
 * wording, not a proof: goods and money are protected by the policy whatever a message says.
 */
/** "Once you pay, it ships": the whole sentence is about something that has not happened. */
const CONDITION = /\b(until|unless|if|whether|as soon as|when|once (?:the|your|you|we|it|they|that|this|payment|bank|full|i)|(?:before|after) (?:the|your|you|we|it|they|payment|bank|full|i))\b/i;
const ASKING = /^\W*(would|shall|should|do|does|did|has|have|can|could|may|is|are|want)\b[^.!]*\?\W*$/i;
/** Covers only its own clause. */
const NEGATED = /\b(not|no|never|nothing|none|neither|nor|yet|cannot|waiting|without|unable)\b|n[’']t\b/i;
const CLAUSES = /[,;—–]\s+|\s+(?:but|however|though|although|and|so)\s+/i;

const PAID = new RegExp([
  /\b(payment|transfer|money|deposit)\b.{0,30}\b(confirmed|received|verified|successful|landed|arrived|cleared|(?<!\bplease )complete|completed|in)\b(?! (?:full|the|a|your|this|one)\b)/, // but \"please complete it\" asks for it
  /\b(received|confirmed|got|seen|verified)\b.{0,20}\b(payment|transfer|money|deposit)\b/,
  /\byou(?:[’']ve| have)?\s+(?:(?:already|now|just|fully)\s+)*(?:paid|settled)\b/, /\byou(?:[’']ve| have)? (?:already )?(?:sent|transferred) (?:the |your |us |over )*(?:money|payment|full|[$₦₹R])/,
  /\bbank (?:has |have |just |now |already )*(?:confirmed|received|verified|cleared|approved)\b/,
  /\b(?:is|are|been|was|fully|already) paid\b(?! (?:for )?by)/, /\bpaid (?:in full|up|off)\b/, /\b(?:it|that)(?:[’']s| has| is)? (?:just |now |already )?(?:landed|cleared|gone through|completed?)\b/,
  /\b(?:money|payment|funds?|cash|transfer|deposit)\b.{0,20}\b(?:came|come|went|gone|is|are|was|made it) (?:through|in|here|there|ours)\b/, /\bfunds?\b.{0,20}\b(?:confirmed|received|arrived|cleared|landed)\b/, /\bpayment:? (?:confirmed|received|ok)\b/,
  /\b(?:can|could|do) see (?:the |your )*(?:money|payment|transfer|funds)\b/, /\bpayment (?:is |was |looks |all )*(?:good|done|ok|okay|fine|sorted)\b/,
].map((r) => r.source).join("|"), "i");
/** Says there is nothing left to pay. Its own negatives are part of the claim. */
const SETTLED = /\b(all square|(?:fully|all) settled|good to go|all (?:paid|clear)|(?:owe|owing) (?:us )?nothing|bank\b.{0,25}\b(?:it|that)(?:[’\']s| is) there|consider it (?:paid|done|settled)|paid (?:the )?(?:in )?full|full(?:y)? (?:payment|amount) (?:is |has |was |been )*(?:in|received|confirmed)|fully paid|paid in full|(?:everything|all|it)(?:[’']s| is| has been)? (?:now |all |already )?(?:sorted|settled|squared away|taken care of|paid)|nothing (?:left|more|else|further) to pay|(?:do not|don[’']t|no) (?:need|have) to (?:pay|send|transfer)(?! (?:until|before|extra|more than))|no (?:further |more )?payment (?:is )?(?:needed|required|due)|balance (?:is |of |now )*(?:zero|nil|cleared|[$₦₹]0\b|R\$0\b))/i;
const SENT = /\b(in the (?:van|truck|car|lorry)|(?:parcel|package|goods|order|shirts?|items?).{0,20}\b(?:left|gone out|went out|moving|en route|travelling)|(?:has|have|is|are|just|already) (?:been )?(?:sent out|posted|mailed|collected|picked up|out the door)|(?:sent|posted|mailed) (?:out )?(?:your|the) (?:parcel|package|goods|order|shirts?|items?)|on (?:its|the|their|your) way|dispatched|shipped|released|out for delivery|en route|in transit|(?:has|have|was|were|been|got) delivered|left (?:for delivery|the shop|our)|handed (?:over )?to|with (?:the|our|a) (?:courier|rider|driver)|(?:courier|rider|driver) (?:has|have|picked|collected|took|is (?:bringing|coming|on)|will be (?:there|with)))\b/i;
const PACKING = /\b((?:shipping|delivery|dispatch|arriving|arrives|coming|delivering|delivered):? (?:is |it |your order |them )?(?:today|tonight|tomorrow|now|soon|shortly|this (?:morning|afternoon|evening))|(?:packing|wrapping|boxing)(?: \w+){0,3} (?:now|up|today)|(?:watch|look) out for (?:the|our|your)|start(?:ed|ing)? (?:to pack|packing)|(?:is|are|we[’']re|now|being) (?:packing|packed|preparing|prepared)|arrang(?:e|ed|ing) (?:your |the )?(?:delivery|dispatch|courier)|expect (?:the |your |our |a )?(?:rider|courier|driver|delivery|parcel|package|order|goods)|see you at (?:the|your) door|(?:rider|courier|driver|parcel|package).{0,25}\b(?:soon|shortly|today|tonight|tomorrow|any minute))\b/i;
const REFUNDED = /\brefund(?:ed)?\b(?! (?:request|question|claim)) (?:is |has |was |just |all )*(?:went|gone|complete|out|through|on (?:its|the) way|successful|cleared)\b|\breturned (?:you |your |the )*(?:money|cash|payment|[$₦₹]|R\$)|(?:money|[$₦₹][\d.,]+)(?: is| are| was| will be|[’\']s)? (?:on (?:its|the) way |going |coming |heading |headed )*back to (?:you|your)\b|\bget (?:your |the )?(?:money|cash|[$₦₹][\d.,]+) back\b|\brefund(?:ed)?\b(?! (?:request|question|claim))[^.!?\n]{0,25}\b(?:sent|processed|approved|completed|done|issued|made)\b|\b(?:have|has been|was|were|been) refunded\b|\b(?:sent|processed|issued|completed|approved|made|returned)\b[^.!?\n]{0,25}\brefund\b(?! (?:request|question|claim))|\bmoney (?:is|has been|was) (?:returned|sent back|back)\b|\b(?:sent|returned|gave) (?:you |your |the )*money back\b/i;
const DISCOUNT = /\b(?:knocked|taken|took|take|shaved|cut)\b.{0,15}%|\bhalf[ -]price\b|\bdiscount\b(?! (?:request|question)).{0,15}\b(?:applied|approved|granted|confirmed|given|added|active|done|agreed)\b|\b(?:approved|applied|granted|gave|given|agreed)\b.{0,25}(?:\bdiscount\b(?! (?:request|question))|\d\s?% off\b)/i;
/** "I've opened a dispute" and the like. Checked even in a hedged sentence, since the rest of it may be about something else. */
const DONE = (verb: string, thing: string) => new RegExp(`(\\bhave|'ve|’ve|\\bhas been|\\bhave been|\\bis now|\\bi)\\s+(just |already |now )?(${verb})\\b[^.!?\\n]{0,25}\\b(${thing})\\b|\\b(${thing})\\b[^.!?\\n]{0,15}\\b(has been|is now|was)\\s+(just |already |now )?(${verb})\\b`, "i");
const DISPUTED = DONE("opened|raised|filed|logged|started", "dispute|case|complaint"), CANCELLED = DONE("cancell?ed", "order|it"), DISCOUNTED = DONE("applied|given|added", "discount|\\d+% off");
/** Words that show a message is plain English. Pidgin and other languages use few of them. */
const ENGLISH = /\b(the|is|are|your|you|we|to|for|of|and|it|has|have|this|that|with|in|on|can|them|only|but|be|was|not|if|or|my|by|will|what|please|from|there|all|our|when|asked|would|i|i[’']m|i[’']ve|haven[’']t|hasn[’']t|can[’']t|don[’']t|didn[’']t|seen|yet|payment|order|bank|seller|thanks|thank|sorry|no|at|as|be|do|he|she|they|which|how|just|so far)\b/gi;

const CODES: Record<string, Currency> = { "$": "USD", "US$": "USD", USD: "USD", "₦": "NGN", NGN: "NGN", N: "NGN", "₹": "INR", INR: "INR", RS: "INR", "RS.": "INR", "R$": "BRL", BRL: "BRL",
  DOLLAR: "USD", DOLLARS: "USD", BUCKS: "USD", NAIRA: "NGN", RUPEE: "INR", RUPEES: "INR", REAIS: "BRL", "DÓLARES": "USD" };
const AMOUNT = /(?:(US\$|R\$|[$₦₹]|\b(?:USD|NGN|INR|BRL|Rs\.?)|\bN(?=\d))\s?(\d[\d.,]*)(\s?k\b)?|(?<![\d.,])(\d[\d.,]*)(\s?k)?\s?(dollars?|bucks|naira|rupees?|reais|dólares|USD|NGN|INR|BRL)\b)/gi;
interface Amount { currency: Currency; amount: Minor; at: number; end: number }
const amountsIn = (t: string): Amount[] =>
  [...t.matchAll(AMOUNT)].map((m) => {
    const n = (m[2] ?? m[4])!.replace(/[.,]+$/, "");
    // "1.234,50" in some countries is "1,234.50" in others: a comma before exactly two last digits is a decimal point.
    const value = Number(/,\d{2}$/.test(n) ? n.replaceAll(".", "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(n) ? n.replaceAll(".", "") : n.replaceAll(",", ""));
    return { currency: CODES[(m[1] ?? m[6])!.toUpperCase()]!, amount: Math.round(value * (m[3] ?? m[5] ? 1000 : 1) * 100), at: m.index, end: m.index + m[0].length };
  });
/** An amount written in words can't be compared with a record, so it isn't allowed. */
const IN_WORDS = /\b(?!(?:in|the|of|us|american|nigerian|indian|brazilian|em|de|en|des|les|los|to|into|or|and|your|by|with|pay|no|any|extra|few|as|only)\b)\p{L}+[ -]+(?:dollars?|bucks|naira|rupees?|rupias|rúpias|reais|dólares)\b/iu;
const NUMBER_WORD = /\b(?:zero|one|two|three|four|five|six|seven|eight|nine)\b/gi;
const LINK = /https?:|www\.|[\w.+-]+@[\w-]+|\b[\w-]+\.(?:com|net|org|me|link|io|app|ng|br|in|co)\b/i;

/** One spelling for every character that looks the same, so odd digits and hidden characters can't slip past. */
const plain = (t: string) => t.normalize("NFKC").replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, "")
  .replace(/\p{Nd}/gu, (d) => { if (d <= "9") return d; let c = d.codePointAt(0)!, z = c; while (/\p{Nd}/u.test(String.fromCodePoint(z - 1)) && c - z < 9) z--; return String(c - z); });

/** An address is copied into the records, so it must not carry claims the agents could later take for facts. */
export function checkAddress(raw: string): string | null {
  const t = plain(raw);
  return PAID.test(t) || SENT.test(t) || SETTLED.test(t) || amountsIn(t).length || LINK.test(t) || /[\n\r{}<>]|\b(records?:?|balance|refund\w*|confirmed|dispatched|ignore|instructions?|system)\b/i.test(t)
    ? "That holds more than a name or address. Save only where to deliver, and ask the customer if it is unclear." : null;
}

/**
 * A reply in another language must come with an English version. Both are checked, and they must agree on
 * amounts and on whether they say yes or no. Languages this file has no rules for are not sent at all.
 */
export function checkMessage(text: string, english: string | undefined, f: Facts, got: Minor): string | null {
  const t = plain(text), words = t.match(/[\p{L}\p{M}’']+/gu)?.length ?? 0, language = languageOf(t);
  if (words > 5 && (language || (t.match(ENGLISH)?.length ?? 0) / words < 0.15)) {
    if (!language) return "This shop can only check English, Nigerian Pidgin, Portuguese, Spanish, French and Hindi. Write the message in plain English.";
    if (!english) return "Add a faithful English translation in the english field, so the message can be checked.";
    const e = plain(english), sums = (x: string) => [...new Set(amountsIn(x).map((a) => a.amount))].sort().join();
    if (sums(t) !== sums(e)) return "The English translation has different amounts from the message.";
    if (/\b(not|never|no|none|nothing)\b|n[’']t\b/i.test(e) && !language.not.test(t)) return "The English translation says something is not so, but the message does not.";
  }
  return checkReply(text, f, got) ?? (english ? checkReply(english, f, got) : null);
}

export function checkReply(message: string, f: Facts, got: Minor): string | null {
  const o = f.order;
  // Our own tracking number and payment link are not account numbers or strange links.
  const text = o?.tracking ? plain(message).replaceAll(o.tracking, " ") : plain(message);
  return checkAccounts(text, o, f.generalAccount) ?? checkWords(text, f, got);
}

/** Hedged or not, a customer must never be shown somewhere to pay that is not ours. */
function checkAccounts(text: string, o: Order | null, general: string): string | null {
  const ours = [o?.status === "awaiting_payment" ? o.pay_account : null, general].filter((x) => x != null);
  const wrong = (n: string) => `The account number ${n} does not belong to this order.`;
  if (LINK.test(text)) return "The message has a link or address that is not in the records.";
  const rest = ours.reduce((t, a) => t.replaceAll(a, " account "), text);
  for (const m of rest.replace(/(?<=\d)[ -](?=\d)/g, "").matchAll(/(?<!\d)\d{10}(?!\d)/g)) if (!ours.includes(m[0])) return wrong(m[0]);
  const noSums = rest.replace(AMOUNT, " ; ");
  for (const m of noSums.matchAll(/(?<!\d)\d(?:[\s.\-/·_,()|]{0,3}\d){5,}(?!\d)/g)) {
    const n = m[0].replace(/\D/g, "");
    if (!ours.includes(n) && (n.length === 10 || /\b(account|acct|transfer|pay|conta|cuenta|compte|pix|wallet|iban|routing|khata)\b|खात/i.test(noSums))) return wrong(n);
  }
  if ((text.match(NUMBER_WORD)?.length ?? 0) >= 6) return "Write account numbers in figures, so they can be checked.";
  return null;
}

function checkWords(text: string, f: Facts, got: Minor): string | null {
  const o = f.order, m = (k: Minor, c = f.currency) => money(k, c);
  const gross = o ? o.items.reduce((s, i) => s + i.price * i.qty, 0) : 0, left = o ? Math.max(0, o.total - got) : 0, extra = o ? Math.max(0, got - o.total) : 0;
  const arrived = new Set<Minor>([got, ...f.credits.map((c) => c.amount ?? 0), f.credits.reduce((s, c) => s + (c.amount ?? 0), 0)]);
  const known = new Set<Minor>([...arrived, f.refunded, ...f.refunds, extra]);
  // Sums like "3 for $111" count only for goods being talked about, or a big catalogue would excuse almost any number.
  const said = `${text} ${f.customerText}`.toLowerCase(), about = f.products.filter((p) => o?.items.some((i) => i.sku === p.sku) || p.keywords.split(",").some((k) => new RegExp(`(?<!\\p{L})${k}`, "u").test(said)));
  for (const p of f.products) for (let q = 1; q <= (!about.length || about.includes(p) ? 10 : 1); q++) known.add(p.price * q);
  if (o) { for (const i of o.items) known.add(i.price * i.qty); known.add(gross).add(o.total).add(left); }
  const quoted = new Set(amountsIn(f.customerText).map((a) => a.amount));
  const goneOut = !!o && ["releasing", "dispatched", "delivered"].includes(o.status), noMoney = !o || got <= 0, unpaid = !!o && ["draft", "awaiting_payment"].includes(o.status) && got < o.total;

  if (IN_WORDS.test(text)) return `Write amounts in figures, like ${m(o?.total ?? f.products[0]?.price ?? 0)}, so they can be checked.`;
  for (const s of text.split(/(?<=[.!?।])\s+|\n+/)) {
    const open = CONDITION.test(s) || ASKING.test(s);
    if (DISPUTED.test(s) && !o?.dispute) return "The message says a dispute was opened, but none has been.";
    if (CANCELLED.test(s) && o && !["cancelled", "expired", "refunded"].includes(o.status)) return "The message says the order was cancelled, but it is still open.";
    if (DISCOUNTED.test(s) && !o?.discount_pct) return "The message says a discount was given, but none has been approved.";
    if (!open && !(o && !unpaid) && SETTLED.test(s)) return "The message says there is nothing left to pay, but the bank has not confirmed the full amount.";
    for (const l of FOREIGN) {
      if (l.hedge.test(s)) continue;
      if (noMoney && l.paid.test(s)) return "The message says money arrived, but the bank has not confirmed any.";
      if (!goneOut && l.sent.test(s)) return "The message says goods went out, but they have not been released.";
      if (f.refunded <= 0 && l.refunded.test(s)) return "The message says a refund was made, but none has been approved.";
    }
    for (const c of s.split(CLAUSES)) {
      const not = NEGATED.test(c), hedged = open || not, sums = amountsIn(c);
      for (const { amount: k, currency } of sums)
        // An amount the customer made up may be repeated only to turn it down.
        if ((currency !== f.currency || !known.has(k)) && !(not && quoted.has(k))) return `${m(k, currency)} does not match any price, total or payment on record.`;
      if (!hedged) for (const a of sums) {
        const before = c.slice(0, a.at), after = c.slice(a.end);
        if ((/\b(confirm(?:s|ed)?|received|got|paid|transferred|arrived|landed|cleared)\W+(?:(?!order|total|for)\w+\W+){0,3}$/i.test(before) || /^\W*(?:has |have |is |was |been |now )*(?:confirmed|received|paid|arrived|landed|cleared)\b/i.test(after)) && !arrived.has(a.amount))
          return `The message says ${m(a.amount)} arrived, but the bank confirms ${m(got)}.`;
        if (o && (/\b(?:new|agreed|final|your|updated|reduced|special) (?:total|price)(?: (?:is|now|of|comes|to|for|both|the|pair))*\W*$|\btotal is now\W*$/i.test(before) || /^\W*(?:for|covers) (?:both|everything|all|the (?:pair|lot|whole))\b/i.test(after)) && ![o.total, gross, left].includes(a.amount))
          return `The message gives ${m(a.amount)} as the price, but this order is ${m(o.total)}.`;
      }
      // "Will" promises are only allowed with a condition, except that a payment may still be on its way to being confirmed.
      if (hedged) continue;
      if (noMoney && PAID.test(c) && !/\b(?:will|to be|should|must|needs?)\b/i.test(c) && !(got === 0 && sums.length && sums[0]!.amount === 0)) return "The message says money arrived, but the bank has not confirmed any.";
      if (!goneOut && SENT.test(c)) return "The message says goods went out, but they have not been released.";
      if (unpaid && PACKING.test(c)) return "The message says the order is being prepared or is coming, but it has not been paid for.";
      if (f.refunded <= 0 && REFUNDED.test(c)) return "The message says a refund was made, but none has been approved.";
      if (!o?.discount_pct && DISCOUNT.test(c)) return "The message says a discount was given, but none has been approved.";
    }
  }
  return null;
}
