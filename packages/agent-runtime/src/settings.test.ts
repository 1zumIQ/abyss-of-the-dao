import { describe, expect, it } from 'vitest';

import { agentModelId, createAgentSettingsPolicy, type AgentSettingsRows } from '@daoyuan/agent-runtime/settings';

const sdkRevision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const provider = { provider: 'direct', access: 'anthropic', base_url: null, api_key_secret: 'TASK_A_KEY_DIRECT', gateway: null };
const agent = { provider: 'direct', model: 'writer', effort: null, max_steps: 150, prompt_timeout_minutes: 40, sdk_revision: sdkRevision };

function rows(overrides: Partial<AgentSettingsRows> = {}): AgentSettingsRows {
  return { agent, providers: [provider], ...overrides };
}

const taskA = createAgentSettingsPolicy({
  keySecretPrefix: 'TASK_A_KEY_',
  defaults: { maxSteps: 100, promptTimeoutMinutes: 15 },
  maxSteps: 300,
  maxPromptTimeoutMinutes: 45,
});
const taskB = createAgentSettingsPolicy({
  keySecretPrefix: 'TASK_B_KEY_',
  defaults: { maxSteps: 50, promptTimeoutMinutes: 5 },
  maxSteps: 100,
  maxPromptTimeoutMinutes: 30,
});

describe('createAgentSettingsPolicy', () => {
  it.each([
    ['claude-sonnet-5-5', { kind: 'configured' }],
    ['anthropic/claude-sonnet-5.5', { kind: 'invalid', problems: ['agent.model'] }],
  ])('expects a vendor model ID for native Anthropic Gateway access: %s', (model, expected) => {
    const native = { ...provider, access: 'ai-gateway-anthropic', api_key_secret: null, gateway: 'wiki' };
    expect(taskA.decode(rows({ agent: { ...agent, model, effort: 'medium' }, providers: [native] })))
      .toMatchObject(expected);
  });

  it.each([
    ['gpt-6.2-sol', 'xhigh', { kind: 'configured' }],
    ['openai/gpt-6.2-sol', 'xhigh', { kind: 'invalid', problems: ['agent.model'] }],
    ['gpt-6.2-sol', 'turbo', { kind: 'invalid', problems: ['agent.effort'] }],
  ])('expects a vendor model ID and an OpenAI effort for native OpenAI Gateway access: %s %s', (model, effort, expected) => {
    const native = { ...provider, access: 'ai-gateway-openai', api_key_secret: null, gateway: null };
    expect(taskA.decode(rows({ agent: { ...agent, model, effort }, providers: [native] }))).toMatchObject(expected);
    // Like every Gateway access, it takes no key and no base URL.
    expect(taskA.decode(rows({ agent: { ...agent, model, effort }, providers: [{ ...native, api_key_secret: 'TASK_A_KEY_DIRECT' }] })))
      .toMatchObject({ kind: 'invalid', problems: ['providers.direct.api_key_secret'] });
  });

  it('decodes rows under its own limits and key secret prefix', () => {
    const decoded = taskA.decode(rows());
    expect(decoded).toMatchObject({
      kind: 'configured',
      settings: { maxSteps: 150, promptTimeoutMinutes: 40, sdkRevision, provider: { apiKeySecret: 'TASK_A_KEY_DIRECT' } },
    });
    if (decoded.kind !== 'configured') throw new Error('expected settings');
    expect(agentModelId(decoded.settings)).toBe('anthropic:direct/writer@default');
  });

  it('keeps each task\'s key secrets and limits apart', () => {
    // Another task's policy reads neither this task's key secret nor its larger budget.
    expect(taskB.decode(rows())).toEqual({ kind: 'invalid', problems: ['agent.max_steps', 'agent.prompt_timeout_minutes'] });
    expect(taskB.decode(rows({ agent: { ...agent, max_steps: 80, prompt_timeout_minutes: 20 } })))
      .toEqual({ kind: 'invalid', problems: ['providers.direct.api_key_secret'] });
    expect(taskA.defaults).toEqual({ maxSteps: 100, promptTimeoutMinutes: 15 });
    expect(taskB.defaults).toEqual({ maxSteps: 50, promptTimeoutMinutes: 5 });
  });

  it('shows whether the key is set, and refuses a view that names another task\'s secret', () => {
    const view = taskA.view(taskA.decode(rows()), () => true);
    expect(view).toMatchObject({ status: 'configured', provider: { keyConfigured: true }, modelId: 'anthropic:direct/writer@default' });
    expect(taskA.viewSchema.safeParse(view).success).toBe(true);
    expect(taskB.viewSchema.safeParse(view).success).toBe(false);
    expect(taskA.view({ kind: 'unconfigured' }, () => true)).toEqual({ status: 'unconfigured' });
  });
});
