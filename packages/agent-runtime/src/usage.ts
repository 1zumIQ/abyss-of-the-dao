import 'server-only';

import * as z from 'zod';

import type { LanguageModelUsage } from 'ai';

/**
 * What an Agent's model calls spent, normalized the same way for every
 * transport. `inputTokens` counts every input token of every request, cached
 * or not, so `inputTokens - cacheReadTokens - cacheWriteTokens` is what was
 * read uncached; `peakInputTokens` is the largest single request, which is
 * how close a conversation came to its context window.
 */
export type AgentModelUsage = Readonly<Omit<z.output<typeof agentModelUsageSchema>, 'models'> & {
  models: readonly string[];
}>;

const MAX_MODELS = 8;
const MAX_MODEL_ID_LENGTH = 200;

const countSchema = z.number().int().nonnegative();

/**
 * A stored usage record. Records written before the breakdown existed hold only
 * input, output and steps; their missing counters read as zero, and their
 * peak as unknown, zero.
 */
const agentModelUsageSchema = z.object({
  inputTokens: countSchema,
  cacheReadTokens: countSchema.default(0),
  cacheWriteTokens: countSchema.default(0),
  outputTokens: countSchema,
  /** Included in outputTokens. */
  reasoningTokens: countSchema.default(0),
  peakInputTokens: countSchema.default(0),
  modelSteps: countSchema,
  /** Reported upstream models in first-seen order, excluding the configured alias. */
  models: z.array(z.string().min(1).max(MAX_MODEL_ID_LENGTH)).max(MAX_MODELS).default([]),
});

export const NO_AGENT_MODEL_USAGE: AgentModelUsage = Object.freeze({
  inputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 0,
  reasoningTokens: 0,
  peakInputTokens: 0,
  modelSteps: 0,
  models: Object.freeze([]),
});

/** The attempt totals a submission needs to subtract, excluding upstream model names. */
export const agentTurnTotalsSchema = agentModelUsageSchema.pick({ inputTokens: true, outputTokens: true, modelSteps: true });

/**
 * Decodes a stored or replayed usage record of any shape this runtime wrote.
 * Nothing stored, or a record no version wrote, reads as no usage: telemetry
 * never fails the work it measures.
 */
export function readAgentModelUsage(stored: unknown): AgentModelUsage {
  const decoded = agentModelUsageSchema.safeParse(stored);
  return decoded.success ? decoded.data : NO_AGENT_MODEL_USAGE;
}

function counted(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : undefined;
}

function field(value: unknown, ...path: readonly string[]): unknown {
  let current = value;
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/**
 * Cache writes the provider reported in its raw usage. The Gateway catalog
 * adapter maps Chat Completions usage without its cache-write counter, so it
 * survives only here, in whichever spelling the upstream API uses.
 */
function rawCacheWriteTokens(raw: unknown): number | undefined {
  return counted(field(raw, 'prompt_tokens_details', 'cache_write_tokens'))
    ?? counted(field(raw, 'input_tokens_details', 'cache_write_tokens'))
    ?? counted(field(raw, 'cache_creation_input_tokens'));
}

/** One model request as the AI SDK reports its step. */
export type AgentModelStep = Readonly<{
  usage: LanguageModelUsage;
  response?: Readonly<{ modelId?: string }>;
}>;

/** Adds one model request to a lane's or attempt's usage. */
export function addAgentModelStep(total: AgentModelUsage, step: AgentModelStep): AgentModelUsage {
  const { usage } = step;
  const inputTokens = counted(usage.inputTokens) ?? 0;
  const cacheReadTokens = counted(usage.inputTokenDetails?.cacheReadTokens) ?? 0;
  const cacheWriteTokens = counted(usage.inputTokenDetails?.cacheWriteTokens) ?? rawCacheWriteTokens(usage.raw) ?? 0;
  const modelId = step.response?.modelId;
  const models = typeof modelId === 'string' && modelId !== '' && modelId.length <= MAX_MODEL_ID_LENGTH
    && !total.models.includes(modelId) && total.models.length < MAX_MODELS
    ? [...total.models, modelId]
    : total.models;
  return {
    inputTokens: total.inputTokens + inputTokens,
    cacheReadTokens: total.cacheReadTokens + cacheReadTokens,
    cacheWriteTokens: total.cacheWriteTokens + cacheWriteTokens,
    outputTokens: total.outputTokens + (counted(usage.outputTokens) ?? 0),
    reasoningTokens: total.reasoningTokens + (counted(usage.outputTokenDetails?.reasoningTokens) ?? 0),
    peakInputTokens: Math.max(total.peakInputTokens, inputTokens),
    modelSteps: total.modelSteps + 1,
    models,
  };
}
