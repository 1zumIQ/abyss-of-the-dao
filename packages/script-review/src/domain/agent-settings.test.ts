import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { describe, expect, it } from 'vitest';

import {
  decodeScriptReviewAgentSettings,
  scriptReviewAgentModelId,
  scriptReviewModelName,
  scriptReviewAgentSettingsView,
  scriptReviewAgentSettingsViewCodec,
  type ScriptReviewAgentSettingsRows,
} from './agent-settings';

// Literal v1 bytes: decoding them proves shipped administration views stay readable.
const frozenViewV1 = '{"schemaVersion":1,"data":{"status":"configured","provider":{"id":"anthropic","access":"anthropic","baseUrl":null,"apiKeySecret":"SCRIPT_REVIEW_AGENT_KEY_ANTHROPIC","keyConfigured":true,"gateway":null},"model":"claude-opus-5-5","modelId":"anthropic:anthropic/claude-opus-5-5@high","effort":"high","maxSteps":120,"promptTimeoutMinutes":10}}';

const sdkRevision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const anthropic = {
  provider: 'anthropic',
  access: 'anthropic',
  base_url: null,
  api_key_secret: 'SCRIPT_REVIEW_AGENT_KEY_ANTHROPIC',
  gateway: null,
};
const gateway = { provider: 'gateway', access: 'ai-gateway', base_url: null, api_key_secret: null, gateway: null };
const agent = { provider: 'anthropic', model: 'claude-opus-5-5', effort: 'high', max_steps: 120, prompt_timeout_minutes: 10, sdk_revision: sdkRevision };

function rows(overrides: Partial<ScriptReviewAgentSettingsRows> = {}): ScriptReviewAgentSettingsRows {
  return { agent, providers: [anthropic, gateway], ...overrides };
}

describe('Script Review Agent settings', () => {
  it('decodes the active provider and records it as a model identity without endpoints or keys', () => {
    const decoded = decodeScriptReviewAgentSettings(rows());
    expect(decoded).toEqual({
      kind: 'configured',
      settings: {
        provider: {
          id: 'anthropic',
          access: 'anthropic',
          baseUrl: null,
          apiKeySecret: 'SCRIPT_REVIEW_AGENT_KEY_ANTHROPIC',
          gateway: null,
        },
        model: 'claude-opus-5-5',
        effort: 'high',
        maxSteps: 120,
        promptTimeoutMinutes: 10,
        sdkRevision,
      },
    });
    if (decoded.kind !== 'configured') throw new Error('expected settings');
    expect(scriptReviewAgentModelId(decoded.settings)).toBe('anthropic:anthropic/claude-opus-5-5@high');

    const compatible = decodeScriptReviewAgentSettings(rows({
      agent: { ...agent, provider: 'deepseek', model: 'deepseek-reasoner', effort: null },
      providers: [{
        provider: 'deepseek',
        access: 'openai-compatible',
        base_url: 'https://api.deepseek.example/v1',
        api_key_secret: 'SCRIPT_REVIEW_AGENT_KEY_DEEPSEEK',
        gateway: null,
      }],
    }));
    expect(compatible.kind === 'configured' && scriptReviewAgentModelId(compatible.settings))
      .toBe('openai-compatible:deepseek/deepseek-reasoner@default');
  });

  it('leaves the Agent unconfigured without an agent row', () => {
    expect(decodeScriptReviewAgentSettings(rows({ agent: null }))).toEqual({ kind: 'unconfigured' });
  });

  it.each([
    ['a secret outside the Agent key prefix', { providers: [{ ...anthropic, api_key_secret: 'WORKSHOP_DATABASE_URL' }] },
      ['providers.anthropic.api_key_secret']],
    ['a direct provider without a key', { providers: [{ ...anthropic, api_key_secret: null }] },
      ['providers.anthropic.api_key_secret']],
    ['a plain-HTTP base URL', { providers: [{ ...anthropic, base_url: 'http://api.example/v1' }] },
      ['providers.anthropic.base_url']],
    ['a base URL carrying credentials', { providers: [{ ...anthropic, base_url: 'https://user:pass@api.example/v1' }] },
      ['providers.anthropic.base_url']],
    ['an OpenAI-compatible provider without a base URL', {
      agent: { ...agent, provider: 'compatible', effort: null },
      providers: [{ ...anthropic, provider: 'compatible', access: 'openai-compatible' }],
    }, ['providers.compatible.base_url']],
    ['AI Gateway access with a key', {
      agent: { ...agent, provider: 'gateway', effort: null },
      providers: [{ ...gateway, api_key_secret: 'SCRIPT_REVIEW_AGENT_KEY_X' }],
    }, ['providers.gateway.api_key_secret']],
    ['an effort the access method does not accept', { agent: { ...agent, effort: 'minimal' } }, ['agent.effort']],
    ['an AI Gateway model without its author', {
      agent: { ...agent, provider: 'gateway', model: 'gpt-5.5', effort: null },
    }, ['agent.model']],
    ['too many steps', { agent: { ...agent, max_steps: 500 } }, ['agent.max_steps']],
    ['no SDK commit', { agent: { ...agent, sdk_revision: null } }, ['agent.sdk_revision']],
    ['an SDK branch name', { agent: { ...agent, sdk_revision: 'main' } }, ['agent.sdk_revision']],
    ['a prompt timeout beyond thirty minutes', { agent: { ...agent, prompt_timeout_minutes: 31 } },
      ['agent.prompt_timeout_minutes']],
    ['a provider row that does not exist', { agent: { ...agent, provider: 'missing' } }, ['agent.provider']],
  ] as const)('reports %s by column, never by value', (_case, overrides, problems) => {
    const decoded = decodeScriptReviewAgentSettings(rows(overrides as Partial<ScriptReviewAgentSettingsRows>));
    expect(decoded).toEqual({ kind: 'invalid', problems });
    expect(JSON.stringify(decoded)).not.toContain('WORKSHOP_DATABASE_URL');
  });

  it('shows administrators whether the key is set, never the key', () => {
    const view = scriptReviewAgentSettingsView(decodeScriptReviewAgentSettings(rows()), () => true);
    const frozen = JSON.parse(frozenViewV1) as { schemaVersion: number; data: object };
    expect(scriptReviewAgentSettingsViewCodec.encode(view)).toEqual({ ...frozen, data: { ...frozen.data, sdkRevision } });
    expect(scriptReviewAgentSettingsView({ kind: 'unconfigured' }, () => true)).toEqual({ status: 'unconfigured' });
    expect(scriptReviewAgentSettingsView({ kind: 'invalid', problems: ['agent.model'] }, () => true))
      .toEqual({ status: 'invalid', problems: ['agent.model'] });
  });

  it('decodes frozen v1 administration view bytes and round-trips them', () => {
    const { data } = decodeFrozenBytes(scriptReviewAgentSettingsViewCodec, frozenViewV1);
    expect(data).toMatchObject({
      status: 'configured',
      provider: { keyConfigured: true },
      modelId: 'anthropic:anthropic/claude-opus-5-5@high',
    });
    expect(scriptReviewAgentSettingsViewCodec.decode(scriptReviewAgentSettingsViewCodec.encode(data)).data)
      .toEqual(data);
  });

  it('strips unknown fields and fails closed on a future version or a broken view', () => {
    const { data } = decodeFrozenBytes(scriptReviewAgentSettingsViewCodec, frozenViewV1);
    if (data.status !== 'configured') throw new Error('expected a configured view');
    expect(scriptReviewAgentSettingsViewCodec.decode({ schemaVersion: 1, data: { ...data, apiKey: 'sk-test' } }).data)
      .toEqual(data);
    const { keyConfigured: _keyConfigured, ...providerWithoutFlag } = data.provider;
    for (const broken of [
      { ...data, provider: providerWithoutFlag },
      { ...data, maxSteps: 0 },
      { ...data, promptTimeoutMinutes: 31 },
      { ...data, sdkRevision: 'main' },
      { ...data, provider: { ...data.provider, apiKeySecret: 'WORKSHOP_DATABASE_URL' } },
    ]) {
      expect(scriptReviewAgentSettingsViewCodec.safeDecode({ schemaVersion: 1, data: broken }).success).toBe(false);
    }
    expect(scriptReviewAgentSettingsViewCodec.safeDecode({ schemaVersion: 2, data }).success).toBe(false);
  });
});

describe('scriptReviewModelName', () => {
  it.each([
    ['openai-compatible:example/review-model@medium', 'review-model'],
    ['anthropic:anthropic/claude-haiku-5-5@default', 'claude-haiku-5-5'],
    ['openai-compatible:openrouter/anthropic/claude-haiku-5-5@high', 'claude-haiku-5-5'],
    ['openai-compatible:example/org/model@v2@high', 'model@v2'],
    ['@cf/openai/gpt-6-luna', 'gpt-6-luna'],
    ['gpt-6-luna', 'gpt-6-luna'],
  ])('reads %s as %s', (id, name) => {
    expect(scriptReviewModelName(id)).toBe(name);
  });
});
