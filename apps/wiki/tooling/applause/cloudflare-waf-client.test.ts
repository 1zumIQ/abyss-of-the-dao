import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';

import { createCloudflareWafClient } from './cloudflare-waf-client';
import {
  CLOUDFLARE_WAF_PHASES,
  cloudflareWafRuleInput,
  createCloudflareWafRules,
} from './cloudflare-waf-rules';

const TOKEN = Promise.resolve('cf-token');

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as Response;
}

function stubFetch(
  handler: (url: string, init: RequestInit) => Response,
): Mock {
  const fetchMock = vi.fn(
    async (url: unknown, init: unknown) => (
      handler(url as string, init as RequestInit)
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('applause Cloudflare WAF client', () => {
  it('reads and decodes a phase entrypoint with bearer authentication', async () => {
    const fetchMock = stubFetch(() => jsonResponse(200, {
      success: true,
      errors: [],
      result: {
        id: 'ruleset-id',
        rules: [{ id: 'rule-id', ref: 'third_party_rule' }],
      },
    }));
    const client = createCloudflareWafClient('zone-id', TOKEN);

    await expect(client.readPhase(CLOUDFLARE_WAF_PHASES.custom)).resolves.toEqual({
      id: 'ruleset-id',
      rules: [{ id: 'rule-id', ref: 'third_party_rule' }],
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

  it('maps a missing phase to null', async () => {
    stubFetch(() => jsonResponse(404, {
      success: false,
      errors: [{ code: 10001, message: 'ruleset not found' }],
    }));

    await expect(
      createCloudflareWafClient('zone-id', TOKEN)
        .readPhase(CLOUDFLARE_WAF_PHASES.ratelimit),
    ).resolves.toBeNull();
  });

  it('patches a rule by stable ruleset and rule identities', async () => {
    const fetchMock = stubFetch(() => jsonResponse(200, {
      success: true,
      errors: [],
      result: {},
    }));
    const rule = createCloudflareWafRules()[0]!;

    await createCloudflareWafClient('zone-id', TOKEN)
      .updateRule('ruleset-id', 'rule-id', rule);

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.cloudflare.com/client/v4/zones/zone-id/rulesets/ruleset-id/rules/rule-id',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify(cloudflareWafRuleInput(rule)),
      }),
    );
  });
});
