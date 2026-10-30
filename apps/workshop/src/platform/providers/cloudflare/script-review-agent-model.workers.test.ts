import { expect, it } from 'vitest';

import type { ScriptReviewAgentSettings } from '@daoyuan/script-review/domain/agent-settings';

import { createScriptReviewAgentModel, scriptReviewAgentProviderKey } from './script-review-agent-model';

const metadata = { attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37201' };
const env = {
  DAOYUAN_ENVIRONMENT: 'preview',
  SCRIPT_REVIEW_AGENT_KEY_DIRECT: 'sk-test',
  WORKSHOP_DATABASE_URL: 'postgres://secret',
} as const;

function settings(
  access: ScriptReviewAgentSettings['provider']['access'],
  overrides: Partial<ScriptReviewAgentSettings> = {},
): ScriptReviewAgentSettings {
  return {
    provider: {
      id: 'direct',
      access,
      baseUrl: access === 'openai-compatible' ? 'https://api.compatible.example/v1' : null,
      apiKeySecret: access === 'ai-gateway' ? null : 'SCRIPT_REVIEW_AGENT_KEY_DIRECT',
      gateway: null,
    },
    model: access === 'ai-gateway' ? 'openai/gpt-5.5' : 'reviewer-model',
    effort: 'high',
    maxSteps: 120,
    promptTimeoutMinutes: 10,
    sdkRevision: 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8',
    ...overrides,
  };
}

it.each([
  ['openai-compatible', 'openai.chat', { openai: { reasoningEffort: 'high' } }],
  ['openai-responses', 'openai.responses', { openai: { store: false, reasoningEffort: 'high', forceReasoning: true } }],
  ['anthropic', 'anthropic.messages', { anthropic: { effort: 'high' } }],
] as const)('builds a %s model with its key secret and effort', async (access, provider, providerOptions) => {
  const built = await createScriptReviewAgentModel(env as never, settings(access), metadata);
  expect(built.model).toMatchObject({ provider, modelId: 'reviewer-model' });
  expect(built.providerOptions).toEqual(providerOptions);

  const withoutEffort = await createScriptReviewAgentModel(env as never, settings(access, { effort: null }), metadata);
  // The Responses API never keeps submitted scripts server-side.
  expect(withoutEffort.providerOptions).toEqual(access === 'openai-responses' ? { openai: { store: false } } : {});
});

it('builds an AI Gateway model only with the AI binding', async () => {
  await expect(createScriptReviewAgentModel(env as never, settings('ai-gateway'), metadata))
    .rejects.toThrow('AI binding');
  const built = await createScriptReviewAgentModel({ ...env, AI: { run: async () => ({}) } } as never, settings('ai-gateway'), metadata);
  expect(built.model).toMatchObject({ modelId: 'openai/gpt-5.5' });
  expect(built.providerOptions).toEqual({});
});

it('reads only key secrets under the Agent prefix, and only when they are set', async () => {
  const direct = settings('anthropic').provider;
  await expect(scriptReviewAgentProviderKey(env, direct)).resolves.toBe('sk-test');
  await expect(scriptReviewAgentProviderKey(env, { ...direct, apiKeySecret: 'WORKSHOP_DATABASE_URL' })).resolves.toBeNull();
  await expect(scriptReviewAgentProviderKey(env, { ...direct, apiKeySecret: 'SCRIPT_REVIEW_AGENT_KEY_UNSET' }))
    .resolves.toBeNull();
  await expect(createScriptReviewAgentModel(
    env as never,
    settings('anthropic', { provider: { ...direct, apiKeySecret: 'SCRIPT_REVIEW_AGENT_KEY_UNSET' } }),
    metadata,
  )).rejects.toThrow('key secret of provider direct');
});

it('reads keys from Secrets Store bindings, treating a missing store secret as unset', async () => {
  const direct = settings('anthropic').provider;
  const stored = { ...direct, apiKeySecret: 'SCRIPT_REVIEW_AGENT_KEY_STORED' };
  const storeEnv = (get: () => Promise<string>) => ({ ...env, SCRIPT_REVIEW_AGENT_KEY_STORED: { get } });

  await expect(scriptReviewAgentProviderKey(storeEnv(async () => 'sk-store'), stored)).resolves.toBe('sk-store');
  await expect(scriptReviewAgentProviderKey(storeEnv(async () => ''), stored)).resolves.toBeNull();
  await expect(scriptReviewAgentProviderKey(storeEnv(() => Promise.reject(new Error('not found'))), stored))
    .resolves.toBeNull();
});
