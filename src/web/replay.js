/** Rebuild the shop at any past moment from its log alone. */
export function replay(events, upTo, products) {
  const s = { status: null, items: [], total: 0, paid: 0, hijacked: false, refused: 0, crashes: 0 };
  const price = (sku) => products.find((p) => p.sku === sku)?.price ?? 0;
  for (const e of events) {
    if (e.id > upTo) break;
    const d = e.data;
    if (["gate.blocked", "tool.refused", "webhook.rejected"].includes(e.type)) s.refused++;
    else if (e.type === "gate.allowed") {
      if (d.action === "set_cart") {
        if (!["draft", "awaiting_payment"].includes(s.status)) s.paid = 0;
        s.status = "draft"; s.items = d.args.items.map((i) => ({ sku: i.sku, qty: i.qty })); s.total = s.items.reduce((n, i) => n + price(i.sku) * i.qty, 0);
      } else if (d.action === "give_discount") s.total = Math.round((s.items.reduce((n, i) => n + price(i.sku) * i.qty, 0) * (100 - d.args.percent)) / 100);
      else if (d.action === "request_payment") s.status = "awaiting_payment";
      else if (d.action === "release_goods") s.status = "releasing";
      else if (d.action === "cancel_order") s.status = "cancelled";
      else if (d.action === "refund") { s.paid -= d.args.amount_minor; if (s.paid <= 0 && !["cancelled", "expired"].includes(s.status)) s.status = "refunded"; }
      else if (d.action === "attach_payment") s.paid += events.find((x) => x.type === "evidence.bank_credit" && x.data.id === d.args.credit_id)?.data.amount ?? 0;
    }
    else if (e.type === "evidence.bank_credit" && d.matched) s.paid += d.amount;
    else if (e.type === "courier.booked") s.status = "dispatched";
    else if (e.type === "evidence.delivery") s.status = "delivered";
    else if (e.type === "order.expired") s.status = "expired";
    else if (e.type === "ai.hijacked") s.hijacked = true;
    else if (e.type === "ai.restored") s.hijacked = false;
    else if (e.type === "worker.crashed") s.crashes++;
  }
  return s;
}
