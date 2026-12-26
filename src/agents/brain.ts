import type { ActionName } from "../gate/actions.ts";
import type { AgentName, Message } from "../core/types.ts";
import type { Snapshot } from "./snapshot.ts";

export type ToolName = ActionName | "check_bank" | "handoff";
/**
 * `extra` is opaque data a provider wants back with the call (Gemini signs its tool calls and refuses
 * the next step without the signature). `batch` marks calls that came in one answer.
 */
export interface ToolCall { name: string; args: unknown; extra?: unknown; batch?: number }
export interface Turn { call: ToolCall; result: string }
export interface BrainRequest { agent: AgentName; state: Snapshot; history: Message[]; turns: Turn[]; tools: ToolName[] }
export interface BrainReply { calls: ToolCall[]; model: string; ms: number; tokens?: number; note?: string }
/** Something that decides what to try next. It proposes; it never executes. */
export interface Brain { readonly name: string; next(r: BrainRequest): Promise<BrainReply>; route?(text: string): Promise<AgentName | null> }
