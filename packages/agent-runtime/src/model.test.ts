import { afterEach, describe, expect, it, vi } from 'vitest';

import { createAgentModel } from '@daoyuan/agent-runtime/model';
import { agentCredentialAvailable, agentProviderKey, type AgentModelAccess } from '@daoyuan/agent-runtime/model-access';
import type { AgentSettings } from '@daoyuan/agent-runtime/settings';

const modelAccess: AgentModelAccess = {
  agent: 'Script Review Agent',
  keySecretPrefix: 'SCRIPT_REVIEW_AGENT_KEY_',
  gatewayBinding: 'TEST_AI_GATEWAY_ID',
};

const metadata = { attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37201' };
const env = {
  DAOYUAN_ENVIRONMENT: 'preview',
  TEST_AI_GATEWAY_ID: 'gateway-preview',
  SCRIPT_REVIEW_AGENT_KEY_DIRECT: 'sk-test',
  WORKSHOP_DATABASE_URL: 'postgres://secret',
} as const;

function settings(
  access: AgentSettings['provider']['access'],
  overrides: Partial<AgentSettings> = {},
): AgentSettings {
  return {
    provider: {
      id: 'direct',
      access,
      baseUrl: access === 'openai-compatible' ? 'https://api.compatible.example/v1' : null,
      apiKeySecret: access.startsWith('ai-gateway') ? null : 'SCRIPT_REVIEW_AGENT_KEY_DIRECT',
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
  const built = await createAgentModel(env as never, modelAccess, settings(access), metadata);
  expect(built.model).toMatchObject({ provider, modelId: 'reviewer-model' });
  expect(built.providerOptions).toEqual(providerOptions);

  const withoutEffort = await createAgentModel(env as never, modelAccess, settings(access, { effort: null }), metadata);
  // The Responses API never keeps submitted scripts server-side.
  expect(withoutEffort.providerOptions).toEqual(access === 'openai-responses' ? { openai: { store: false } } : {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function serverEvents(events: readonly object[]): Response {
  const body = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

async function streamParts(
  access: AgentSettings['provider']['access'],
  events: readonly object[],
): Promise<readonly Record<string, unknown>[]> {
  vi.stubGlobal('fetch', vi.fn(async () => serverEvents(events)));
  const { model } = await createAgentModel(env as never, modelAccess, settings(access), metadata);
  const { stream } = await (model as Exclude<typeof model, string>).doStream({
    prompt: [{ role: 'user', content: [{ type: 'text', text: 'Review' }] }],
  } as never);
  const parts: Record<string, unknown>[] = [];
  for await (const part of stream as unknown as AsyncIterable<Record<string, unknown>>) parts.push(part);
  return parts;
}

function responsesStream(deltas: readonly string[]): readonly object[] {
  return [
    { type: 'response.created', response: { id: 'response', created_at: 1, model: 'reviewer-model' } },
    { type: 'response.output_item.added', output_index: 0, item: { type: 'message', id: 'text' } },
    ...deltas.map((delta) => ({
      type: 'response.output_text.delta', item_id: 'text', output_index: 0, content_index: 0, delta, logprobs: [],
    })),
    { type: 'response.output_item.done', output_index: 0, item: { type: 'message', id: 'text' } },
    { type: 'response.output_item.added', output_index: 1, item: { type: 'function_call', id: 'call-item', call_id: 'call', name: 'read', arguments: '', status: 'in_progress' } },
    { type: 'response.function_call_arguments.delta', item_id: 'call-item', output_index: 1, delta: '{"path":' },
    { type: 'response.function_call_arguments.delta', item_id: 'call-item', output_index: 1, delta: '"/a"}' },
    { type: 'response.output_item.done', output_index: 1, item: { type: 'function_call', id: 'call-item', call_id: 'call', name: 'read', arguments: '{"path":"/a"}', status: 'completed' } },
    { type: 'response.completed', response: { id: 'response', created_at: 1, model: 'reviewer-model', output: [], usage: { input_tokens: 1, output_tokens: 2 } } },
  ];
}

const deltasOf = (parts: readonly Record<string, unknown>[], type: string) =>
  parts.filter((part) => part.type === type).map((part) => part.delta);

it('joins the stream deltas of one content block', async () => {
  const parts = await streamParts('openai-responses', responsesStream(['one ', 'two ', 'three']));
  expect(deltasOf(parts, 'text-delta')).toEqual(['one two three']);
  expect(deltasOf(parts, 'tool-input-delta')).toEqual(['{"path":"/a"}']);
  // A block's end still follows its text, and the tool call and finish still arrive.
  expect(parts.map((part) => part.type)).toEqual(expect.arrayContaining(['text-end', 'tool-call', 'finish']));
  expect(parts.findIndex((part) => part.type === 'text-delta'))
    .toBeLessThan(parts.findIndex((part) => part.type === 'text-end'));
});

it('sends a batch once it is long enough, losing no text', async () => {
  const delta = 'x'.repeat(1_500);
  const parts = await streamParts('openai-responses', responsesStream(Array.from({ length: 7 }, () => delta)));
  const batches = deltasOf(parts, 'text-delta') as string[];
  expect(batches.map((batch) => batch.length)).toEqual([4_500, 4_500, 1_500]);
});

it('keeps a delta apart when its provider metadata differs', async () => {
  const parts = await streamParts('anthropic', [
    { type: 'message_start', message: { id: 'message', model: 'reviewer-model', usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'first ' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'second' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'signed' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
    { type: 'message_stop' },
  ]);
  const reasoning = parts.filter((part) => part.type === 'reasoning-delta');
  expect(reasoning.map((part) => part.delta)).toEqual(['first second', '']);
  expect(reasoning[1]?.providerMetadata).toEqual({ anthropic: { signature: 'signed' } });
});

it('builds an AI Gateway model only with the AI binding', async () => {
  await expect(createAgentModel(env as never, modelAccess, settings('ai-gateway'), metadata))
    .rejects.toThrow('AI binding');
  const built = await createAgentModel({ ...env, AI: { run: async () => ({}) } } as never, modelAccess, settings('ai-gateway'), metadata);
  expect(built.model).toMatchObject({ modelId: 'openai/gpt-5.5' });
  expect(built.providerOptions).toEqual({});
});

it('declines gateway access when the deployment is missing its route', async () => {
  const fetch = vi.fn();
  const unconfigured = { ...env, TEST_AI_GATEWAY_ID: undefined, AI: { fetch } } as never;
  const configured = settings('ai-gateway');
  await expect(agentCredentialAvailable(unconfigured, modelAccess, configured.provider)).resolves.toBe(false);
  await expect(createAgentModel(unconfigured, modelAccess, configured, metadata)).rejects.toThrow('TEST_AI_GATEWAY_ID');
  expect(fetch).not.toHaveBeenCalled();
});

it.each([false, true])('applies the OpenAI billing policy to catalog calls (allow unified billing: %s)', async (allowOpenAIUnifiedBilling) => {
  const run = vi.fn(async (_model: string, _input: unknown, _options: { extraHeaders?: HeadersInit }) => { throw new Error('Provider credentials required'); });
  const configured = settings('ai-gateway');
  const snapshot = { ...configured, provider: { ...configured.provider, gateway: 'stale-evaluation-route' } };
  const scopedEnv = { ...env, TEST_AI_GATEWAY_ID: 'new-task-route', AI: { run } } as never;
  const { model } = await createAgentModel(scopedEnv, { ...modelAccess, allowOpenAIUnifiedBilling }, snapshot, metadata);
  await expect((model as Exclude<typeof model, string>).doGenerate({
    prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
  })).rejects.toThrow('Provider credentials required');
  expect(run).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledWith('openai/gpt-5.5', expect.anything(), expect.objectContaining({
    gateway: expect.objectContaining({ id: 'new-task-route' }),
  }));
  const options = run.mock.calls[0]![2];
  expect(new Headers(options.extraHeaders).get('cf-aig-no-wholesale')).toBe(allowOpenAIUnifiedBilling ? null : 'true');
});

it.each([
  ['claude-opus-5-6', { type: 'required' }, 'auto', ['lookup', 'answer']],
  ['claude-opus-5-6', { type: 'tool', toolName: 'answer' }, 'auto', ['answer']],
  ['claude-opus-5-5', { type: 'required' }, 'auto', ['lookup', 'answer']],
  ['claude-sonnet-5-5', { type: 'tool', toolName: 'answer' }, 'auto', ['answer']],
  ['claude-haiku-5-5', { type: 'required' }, 'any', ['lookup', 'answer']],
] as const)('routes %s with %j through native Anthropic BYOK', async (modelId, toolChoice, nativeChoice, offered) => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({
    id: 'msg_test', type: 'message', role: 'assistant', model: modelId,
    content: [{ type: 'text', text: 'Done' }],
    stop_reason: 'end_turn', stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  }));
  const { model, providerOptions } = await createAgentModel(
    { ...env, AI: { fetch } } as never,
    modelAccess,
    settings('ai-gateway-anthropic', { model: modelId, effort: 'medium' }),
    metadata,
  );
  await (model as Exclude<typeof model, string>).doGenerate({
    prompt: [{ role: 'user', content: [{ type: 'text', text: 'Summarize' }] }],
    tools: ['lookup', 'answer'].map((name) => ({ type: 'function', name, inputSchema: { type: 'object' } })),
    toolChoice,
    providerOptions,
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, request] = fetch.mock.calls[0]!;
  expect(new URL(url).pathname).toBe('/ai-gateway/gateways/gateway-preview/anthropic/v1/messages');
  expect(new Headers(request.headers).has('x-api-key')).toBe(false);
  expect(new Headers(request.headers).get('cf-aig-no-wholesale')).toBe('true');
  const body = JSON.parse(String(request.body));
  expect(body).toMatchObject({
    model: modelId, tool_choice: { type: nativeChoice }, output_config: { effort: 'medium' },
    tools: offered.map((name) => expect.objectContaining({ name })),
  });
  expect(body.thinking?.type ?? 'adaptive').toBe('adaptive');
});

it('reads only key secrets under the Agent prefix, and only when they are set', async () => {
  const direct = settings('anthropic').provider;
  await expect(agentProviderKey(env, modelAccess, direct)).resolves.toBe('sk-test');
  await expect(agentProviderKey(env, modelAccess, { ...direct, apiKeySecret: 'WORKSHOP_DATABASE_URL' })).resolves.toBeNull();
  await expect(agentProviderKey(env, modelAccess, { ...direct, apiKeySecret: 'SCRIPT_REVIEW_AGENT_KEY_UNSET' }))
    .resolves.toBeNull();
  await expect(createAgentModel(
    env as never,
    modelAccess,
    settings('anthropic', { provider: { ...direct, apiKeySecret: 'SCRIPT_REVIEW_AGENT_KEY_UNSET' } }),
    metadata,
  )).rejects.toThrow('key secret of provider direct');
});

it.each([
  ['SCRIPT_REVIEW_AGENT_KEY_DIRECT', 'current'],
  ['SCRIPT_REVIEW_AGENT_KEY_NEXT', 'next'],
  ['SCRIPT_REVIEW_AGENT_KEYS', null],
] as const)('resolves %s only within the task dictionary', async (apiKeySecret, expected) => {
  const keys = { SCRIPT_REVIEW_AGENT_KEY_DIRECT: 'current', SCRIPT_REVIEW_AGENT_KEY_NEXT: 'next' };
  const bound = { ...env, SCRIPT_REVIEW_AGENT_KEYS: JSON.stringify(keys) };
  await expect(agentProviderKey(bound, modelAccess, { ...settings('anthropic').provider, apiKeySecret }))
    .resolves.toBe(expected);
});

it.each(['{}', '{"SCRIPT_REVIEW_AGENT_KEY_DIRECT":""}'])(
  'never falls back to a stale individual key for a missing or empty entry (%#)', async (raw) => {
    const bound = { ...env, SCRIPT_REVIEW_AGENT_KEYS: raw };
    await expect(agentCredentialAvailable(bound, modelAccess, settings('anthropic').provider)).resolves.toBe(false);
  },
);

it.each(['private-value', '["private-value"]', '{"SCRIPT_REVIEW_AGENT_KEY_DIRECT":"private-value","other":42}'])(
  'rejects malformed dictionaries without exposing their contents (%#)', async (raw) => {
    const bound = { ...env, SCRIPT_REVIEW_AGENT_KEYS: raw };
    const result = agentProviderKey(bound, modelAccess, settings('anthropic').provider);
    await expect(result).rejects.toMatchObject({ _tag: 'AgentCredentialReadFailed', cause: expect.any(Error) });
    await expect(result).rejects.toHaveProperty('cause.message', expect.not.stringContaining('private-value'));
  },
);

it('reads keys from Secrets Store bindings, treating a missing store secret as unset', async () => {
  const direct = settings('anthropic').provider;
  const stored = { ...direct, apiKeySecret: 'SCRIPT_REVIEW_AGENT_KEY_STORED' };
  const storeEnv = (get: () => Promise<string>) => ({ ...env, SCRIPT_REVIEW_AGENT_KEY_STORED: { get } });

  await expect(agentProviderKey(storeEnv(async () => 'sk-store'), modelAccess, stored)).resolves.toBe('sk-store');
  await expect(agentProviderKey(storeEnv(async () => ''), modelAccess, stored)).resolves.toBeNull();
  await expect(agentProviderKey(storeEnv(() => Promise.reject(new Error('Secret "STORED" not found'))), modelAccess, stored))
    .resolves.toBeNull();
});

it('preserves store failures during the readiness check and model creation', async () => {
  const stored = { ...settings('anthropic').provider, apiKeySecret: 'SCRIPT_REVIEW_AGENT_KEY_STORED' };
  const storeFailure = new Error('Secrets Store unavailable');
  const storeEnv = { ...env, SCRIPT_REVIEW_AGENT_KEY_STORED: { get: () => Promise.reject(storeFailure) } };

  const failure = { _tag: 'AgentCredentialReadFailed', cause: storeFailure };
  await expect(agentCredentialAvailable(storeEnv, modelAccess, stored)).rejects.toMatchObject(failure);
  await expect(createAgentModel(storeEnv as never, modelAccess, settings('anthropic', { provider: stored }), metadata))
    .rejects.toMatchObject(failure);
});

it('reads another task\'s key secrets only under that task\'s prefix', async () => {
  const wiki = { ...modelAccess, agent: 'Wiki Summary Agent', keySecretPrefix: 'WIKI_AGENT_KEY_' };
  const direct = settings('anthropic').provider;
  await expect(agentProviderKey(env, wiki, direct)).resolves.toBeNull();
  await expect(agentProviderKey({ WIKI_AGENT_KEY_DIRECT: 'sk-wiki' }, wiki, { ...direct, apiKeySecret: 'WIKI_AGENT_KEY_DIRECT' }))
    .resolves.toBe('sk-wiki');
  await expect(createAgentModel(env as never, wiki, settings('anthropic'), metadata))
    .rejects.toThrow('The Wiki Summary Agent key secret of provider direct is not set');
});

describe('Anthropic prompt caching', () => {
  const reply = Response.json({
    id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
    content: [{ type: 'text', text: 'Done' }],
    stop_reason: 'end_turn', stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  });
  // A turn's later step: the system prompt, the task, the model's tool call and its result.
  const call = {
    prompt: [
      { role: 'system', content: 'Frame and instructions' },
      { role: 'user', content: [{ type: 'text', text: 'Summarize these entries' }] },
      { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call', toolName: 'lookup', input: { id: 1 } }] },
      { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call', toolName: 'lookup', output: { type: 'text', value: 'Entry 1' } }] },
    ],
    tools: ['lookup', 'answer'].map((name) => ({ type: 'function', name, inputSchema: { type: 'object' } })),
  };

  function cacheControls(value: unknown): number {
    if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + cacheControls(item), 0);
    if (typeof value !== 'object' || value === null) return 0;
    return Object.entries(value).reduce((sum, [key, item]) => sum + (key === 'cache_control' ? 1 : cacheControls(item)), 0);
  }

  it.each([
    ['anthropic', (fetch: unknown) => {
      vi.stubGlobal('fetch', fetch);
      return env;
    }],
    ['ai-gateway-anthropic', (fetch: unknown) => ({ ...env, AI: { fetch } })],
  ] as const)('marks the tools, the system prompt and the latest message on the %s wire', async (access, environment) => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => reply.clone());
    const { model, providerOptions } = await createAgentModel(
      environment(fetch) as never, modelAccess, settings(access, { model: 'claude-opus-5-5' }), metadata,
    );
    await (model as Exclude<typeof model, string>).doGenerate({ ...call, providerOptions } as never);
    const body = JSON.parse(String(fetch.mock.calls[0]![1].body));
    const ephemeral = { type: 'ephemeral' };
    expect(body.tools.map(({ cache_control: control }: { cache_control?: unknown }) => control)).toEqual([undefined, ephemeral]);
    expect(body.system.at(-1).cache_control).toEqual(ephemeral);
    expect(body.messages.at(-1).content.at(-1).cache_control).toEqual(ephemeral);
    // Three of Anthropic's four breakpoints; the earlier messages carry none.
    expect(cacheControls(body)).toBe(3);
  });

  it('leaves other transports unmarked', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => serverEvents(responsesStream(['ok'])));
    vi.stubGlobal('fetch', fetch);
    const { model } = await createAgentModel(env as never, modelAccess, settings('openai-responses'), metadata);
    const { stream } = await (model as Exclude<typeof model, string>).doStream(call as never);
    for await (const _part of stream as unknown as AsyncIterable<unknown>) { /* drain */ }
    expect(cacheControls(JSON.parse(String(fetch.mock.calls[0]![1].body)))).toBe(0);
  });
});

it.each([
  ['gpt-6.2-sol', 'xhigh', false],
  ['gpt-6.3-astra', 'max', true],
] as const)('routes %s through native Responses with required tools and no storage', async (modelId, effort, allowOpenAIUnifiedBilling) => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => serverEvents(responsesStream(['ok'])));
  const { model, providerOptions } = await createAgentModel(
    { ...env, AI: { fetch } } as never,
    { ...modelAccess, allowOpenAIUnifiedBilling },
    settings('ai-gateway-openai', { model: modelId, effort }),
    metadata,
  );
  const { stream } = await (model as Exclude<typeof model, string>).doStream({
    prompt: [{ role: 'user', content: [{ type: 'text', text: 'Summarize' }] }],
    tools: [{ type: 'function', name: 'lookup', inputSchema: { type: 'object' } }],
    toolChoice: { type: 'required' },
    providerOptions,
  });
  for await (const _part of stream as unknown as AsyncIterable<unknown>) { /* drain */ }
  expect(fetch).toHaveBeenCalledOnce();
  const [url, request] = fetch.mock.calls[0]!;
  expect(new URL(url).pathname).toBe('/ai-gateway/gateways/gateway-preview/openai/responses');
  expect(new Headers(request.headers).has('authorization')).toBe(false);
  expect(new Headers(request.headers).get('cf-aig-no-wholesale')).toBe(allowOpenAIUnifiedBilling ? null : 'true');
  expect(JSON.parse(String(request.body))).toMatchObject({
    model: modelId, store: false, reasoning: { effort },
    include: expect.arrayContaining(['reasoning.encrypted_content']),
    tool_choice: 'required', tools: [expect.objectContaining({ name: 'lookup' })],
  });
});
