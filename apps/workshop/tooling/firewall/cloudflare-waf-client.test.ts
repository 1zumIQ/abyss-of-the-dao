import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';

import { createCloudflareWafClient } from './cloudflare-waf-client';
import {
  CLOUDFLARE_WAF_PHASES,
  cloudflareWafRuleInput,
  createCloudflareWafRules,
} from './cloudflare-waf-rules';

const ZONE_ID = 'zone-id';
const TOKEN = Promise.resolve('cf-token');

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as Response;
}

function rulesetBody(rules: unknown[] = []) {
  return {
    success: true,
    errors: [],
    result: { id: 'ruleset-id', rules },
  };
}

function stubFetch(handler: (url: string, init: RequestInit) => Response): Mock {
  const fetchMock = vi.fn(
    async (url: unknown, init: unknown) => handler(url as string, init as RequestInit),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Workshop artifact Cloudflare WAF client', () => {
  it('reads a phase entrypoint with bearer auth and decodes the envelope', async () => {
    const fetchMock = stubFetch(() => jsonResponse(200, rulesetBody([
      { id: 'rule-1', ref: 'third_party_rule' },
    ])));
    const client = createCloudflareWafClient(ZONE_ID, TOKEN);

    const ruleset = await client.readPhase(CLOUDFLARE_WAF_PHASES.custom);

    expect(ruleset).toEqual({
      id: 'ruleset-id',
      rules: [{ id: 'rule-1', ref: 'third_party_rule' }],
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.cloudflare.com/client/v4/zones/zone-id/rulesets/phases/http_request_firewall_custom/entrypoint',
      expect.objectContaining({
        method: 'GET',
        headers: {
          Authorization: 'Bearer cf-token',
          'Content-Type': 'application/json',
        },
      }),
    );
  });

  it('maps a missing phase entrypoint to null', async () => {
    stubFetch(() => jsonResponse(404, {
      success: false,
      errors: [{ code: 10001, message: 'ruleset not found' }],
    }));
    const client = createCloudflareWafClient(ZONE_ID, TOKEN);

    await expect(client.readPhase(CLOUDFLARE_WAF_PHASES.ratelimit))
      .resolves.toBeNull();
  });

  it('creates a phase entrypoint with the desired rule inputs', async () => {
    const fetchMock = stubFetch(() => jsonResponse(200, rulesetBody()));
    const client = createCloudflareWafClient(ZONE_ID, TOKEN);
    const rules = createCloudflareWafRules().filter(
      (rule) => rule.phase === CLOUDFLARE_WAF_PHASES.custom,
    );

    await client.createPhase(CLOUDFLARE_WAF_PHASES.custom, rules);

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.cloudflare.com/client/v4/zones/zone-id/rulesets/phases/http_request_firewall_custom/entrypoint',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ rules: rules.map(cloudflareWafRuleInput) }),
      }),
    );
  });

  it('adds, updates, and deletes rules on their ruleset paths', async () => {
    const fetchMock = stubFetch(() => jsonResponse(200, rulesetBody()));
    const client = createCloudflareWafClient(ZONE_ID, TOKEN);
    const rule = createCloudflareWafRules()[0]!;

    await client.addRule('ruleset-id', rule);
    await client.updateRule('ruleset-id', 'rule-id', rule);
    await client.deleteRule('ruleset-id', 'rule-id');

    const input = JSON.stringify(cloudflareWafRuleInput(rule));
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://api.cloudflare.com/client/v4/zones/zone-id/rulesets/ruleset-id/rules',
      expect.objectContaining({ method: 'POST', body: input }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://api.cloudflare.com/client/v4/zones/zone-id/rulesets/ruleset-id/rules/rule-id',
      expect.objectContaining({ method: 'PATCH', body: input }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      'https://api.cloudflare.com/client/v4/zones/zone-id/rulesets/ruleset-id/rules/rule-id',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('throws the provider error details on a failed request', async () => {
    stubFetch(() => jsonResponse(403, {
      success: false,
      errors: [{ code: 10000, message: 'forbidden' }],
    }));
    const client = createCloudflareWafClient(ZONE_ID, TOKEN);

    await expect(client.readPhase(CLOUDFLARE_WAF_PHASES.custom))
      .rejects.toThrow('forbidden');
  });

  it('throws on unreadable JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => 'not json',
    } as Response)));
    const client = createCloudflareWafClient(ZONE_ID, TOKEN);

    await expect(client.readPhase(CLOUDFLARE_WAF_PHASES.custom))
      .rejects.toThrow('unreadable JSON');
  });
});
