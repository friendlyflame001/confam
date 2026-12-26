import type { Currency } from "./types.ts";

/**
 * The demo shop, set in four cities. Fake payment proofs are a problem wherever people sell through
 * chat, so nothing else in the code knows which country a shop is in: only its currency travels.
 */
export interface Market { city: string; shop: string; owner: string; buyer: string; currency: Currency; address: string; goods: [name: string, price: number, extraWords?: string][] }
export const MARKETS = {
  us: { city: "New York", shop: "Maya's Print Room", owner: "Maya", buyer: "Jordan Lee", currency: "USD", address: "48 Bergen St, Brooklyn",
    goods: [["Linen tunic", 64_00], ["Indigo shirt", 37_00], ["Leather slides", 45_00], ["Patterned tote bag", 28_00], ["Bead necklace", 24_00]] },
  ng: { city: "Lagos", shop: "Temi's Adire", owner: "Temi", buyer: "Ada Obi", currency: "NGN", address: "14 Bode Thomas, Surulere",
    goods: [["Linen kaftan", 32_000_00], ["Adire shirt", 18_500_00, "adire"], ["Leather slides", 15_000_00], ["Ankara tote bag", 9_000_00, "ankara"], ["Coral bead necklace", 6_500_00, "coral"]] },
  in: { city: "Mumbai", shop: "Meera's Block Prints", owner: "Meera", buyer: "Rohan Shah", currency: "INR", address: "22 Hill Road, Bandra West",
    goods: [["Linen kurta", 2_400_00, "kurta"], ["Indigo shirt", 1_450_00], ["Leather chappals", 1_800_00, "chappal,chappals"], ["Printed tote bag", 950_00], ["Bead necklace", 650_00]] },
  br: { city: "São Paulo", shop: "Ateliê da Lu", owner: "Lu", buyer: "Rafael Souza", currency: "BRL", address: "Rua Augusta 1200, Consolação",
    goods: [["Linen tunic", 249_00], ["Indigo shirt", 149_00], ["Leather slides", 189_00], ["Patterned tote bag", 99_00], ["Bead necklace", 79_00]] },
} satisfies Record<string, Market>;
export type MarketId = keyof typeof MARKETS;
export const isMarket = (x: unknown): x is MarketId => typeof x === "string" && Object.hasOwn(MARKETS, x);

/** Sku, stock and search words are the same everywhere; names and prices come from the market. */
export const SHELF: [sku: string, stock: number, words: string][] = [
  ["KAF-01", 6, "kaftan,caftan,linen,tunic"], ["ADI-01", 12, "shirt"], ["SLD-01", 8, "slides,slide,sandal,slippers,palm"],
  ["TOT-01", 20, "tote,bag"], ["BED-01", 3, "bead,beads,necklace"],
];
