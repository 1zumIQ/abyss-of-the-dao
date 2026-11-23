import { expect, it, vi } from 'vitest';

import { createAgentModel } from '@daoyuan/agent-runtime/model';
import { addAgentModelStep, NO_AGENT_MODEL_USAGE, readAgentModelUsage } from '@daoyuan/agent-runtime/usage';

const access = { agent: 'Wiki Summary Agent', keySecretPrefix: 'WIKI_AGENT_KEY_', gatewayBinding: 'TEST_AI_GATEWAY_ID' };

it('keeps the cache writes a Gateway catalog reply carries only in its raw usage', async () => {
  // A synthetic Chat Completions reply: 3,000 input tokens, of which 2,000 read from and 900 written to the cache.
  const run = vi.fn(async () => Response.json({
    id: 'chat', object: 'chat.completion', created: 1, model: 'anthropic/claude-opus-5-5',
    choices: [{ index: 0, message: { role: 'assistant', content: 'Done' }, finish_reason: 'stop' }],
    usage: {
      prompt_tokens: 3_000, completion_tokens: 400, total_tokens: 3_400,
      prompt_tokens_details: { cached_tokens: 2_000, cache_write_tokens: 900 },
      completion_tokens_details: { reasoning_tokens: 150 },
    },
  }));
  const { model } = await createAgentModel(
    { DAOYUAN_ENVIRONMENT: 'preview', TEST_AI_GATEWAY_ID: 'wiki-preview', AI: { run } } as never,
    access,
    {
      provider: { id: 'catalog', access: 'ai-gateway', baseUrl: null, apiKeySecret: null, gateway: null },
      model: 'anthropic/claude-opus-5-5', effort: null, maxSteps: 10, promptTimeoutMinutes: 10,
      sdkRevision: 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8',
    },
    {},
  );
  const result = await (model as Exclude<typeof model, string>).doGenerate({
    prompt: [{ role: 'user', content: [{ type: 'text', text: 'Summarize' }] }],
  } as never);
  // The adapter's own mapping drops the writes, counting them as uncached input.
  expect(result.usage.inputTokens).toMatchObject({ total: 3_000, cacheRead: 2_000, cacheWrite: undefined, noCache: 1_000 });

  const usage = addAgentModelStep(NO_AGENT_MODEL_USAGE, {
    usage: {
      inputTokens: 3_000,
      inputTokenDetails: { noCacheTokens: 1_000, cacheReadTokens: 2_000, cacheWriteTokens: undefined },
      outputTokens: 400,
      outputTokenDetails: { textTokens: undefined, reasoningTokens: 150 },
      totalTokens: 3_400,
      raw: (result.usage as { raw?: unknown }).raw as never,
    },
    response: { modelId: 'claude-opus-5-5' },
  });
  expect(usage).toEqual({
    inputTokens: 3_000, cacheReadTokens: 2_000, cacheWriteTokens: 900, outputTokens: 400, reasoningTokens: 150,
    peakInputTokens: 3_000, modelSteps: 1, models: ['claude-opus-5-5'],
  });
});

it('sums requests, keeps the largest one as the peak and names each upstream model once', () => {
  const step = (inputTokens: number, cacheReadTokens: number, modelId: string) => ({
    usage: {
      inputTokens,
      inputTokenDetails: { noCacheTokens: inputTokens - cacheReadTokens, cacheReadTokens, cacheWriteTokens: 0 },
      outputTokens: 100,
      outputTokenDetails: { textTokens: 100, reasoningTokens: undefined },
      totalTokens: inputTokens + 100,
    },
    response: { modelId },
  });
  const total = [step(80_000, 0, 'deepseek-v4.1-flash'), step(117_000, 79_000, 'deepseek-v4.1-flash'), step(90_000, 90_000, 'kimi-k3')]
    .reduce(addAgentModelStep, NO_AGENT_MODEL_USAGE);
  expect(total).toMatchObject({
    inputTokens: 287_000, cacheReadTokens: 169_000, outputTokens: 300, peakInputTokens: 117_000, modelSteps: 3,
    models: ['deepseek-v4.1-flash', 'kimi-k3'],
  });
});

it('reads a record written before the breakdown, and an unreadable one as no usage', () => {
  expect(readAgentModelUsage({ inputTokens: 2_000, outputTokens: 300, modelSteps: 2 })).toEqual({
    inputTokens: 2_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 300, reasoningTokens: 0,
    peakInputTokens: 0, modelSteps: 2, models: [],
  });
  expect(readAgentModelUsage(undefined)).toEqual(NO_AGENT_MODEL_USAGE);
  expect(readAgentModelUsage({ inputTokens: -1 })).toEqual(NO_AGENT_MODEL_USAGE);
});
