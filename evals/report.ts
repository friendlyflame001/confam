import { mkdirSync, writeFileSync } from "node:fs";
export function save(name: string, data: object) {
  mkdirSync(new URL("./results/", import.meta.url), { recursive: true });
  const file = new URL(`./results/${name}.json`, import.meta.url);
  writeFileSync(file, JSON.stringify({ ranAt: new Date().toISOString(), node: process.version, ...data }, null, 2) + "\n");
  console.log(`\nSaved to evals/results/${name}.json`);
}
export const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0); };
