import type { Config } from "../core/config.ts";
import { openDb, type Db } from "../core/db.ts";
import type { Brain } from "../agents/brain.ts";
import { LlmBrain, ResilientBrain } from "../agents/llm.ts";
import { RulesBrain } from "../agents/rules.ts";
import { Gate } from "../gate/gate.ts";
import { loadSigner } from "../gate/permit.ts";
import type { Policy } from "../gate/policy.ts";
import { paystack } from "../payments/paystack.ts";
import type { PaymentProvider } from "../payments/provider.ts";
import { simBank } from "../payments/simbank.ts";
import type { Deps } from "./worker.ts";

export const provider = (cfg: Config): PaymentProvider => (cfg.paystackKey ? paystack(cfg.paystackKey) : simBank(cfg));
export function makeBrain(cfg: Config): Brain {
  const rules = new RulesBrain();
  if (!cfg.llm) return rules;
  const models = [cfg.llm.model, cfg.llm.fallbackModel].filter((m): m is string => !!m);
  return new ResilientBrain(models.map((m) => new LlmBrain(cfg.llm!, m, cfg.llmTimeoutMs)), rules);
}
export function makeDeps(cfg: Config, over: { db?: Db; brain?: Brain; policy?: Policy; crash?: () => void } = {}): Deps {
  const db = over.db ?? openDb(cfg.dataDir);
  return {
    cfg, db, gate: new Gate(db, loadSigner(cfg.dataDir), cfg.paymentWindowMs, over.policy), brain: over.brain ?? makeBrain(cfg),
    bank: provider(cfg), ...(over.crash ? { crash: over.crash } : {}),
  };
}
