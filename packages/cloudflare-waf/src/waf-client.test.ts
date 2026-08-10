import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';

import {
  CLOUDFLARE_WAF_PHASES,
  cloudflareWafRuleInput,
  type CloudflareWafDesiredRule,
} from '@daoyuan/cloudflare-waf/rules';
import { createCloudflareWafClient } from '@daoyuan/cloudflare-waf/waf-client';

const TOKEN = Promise.resolve('cf-token');

const RULE: CloudflareWafDesiredRule = {
  ref: 'fixture_method_deny',
  description: 'Fixture method deny',
  expression: '(http.host eq "daoyuan.mayuworld.com" '
    + 'and (not http.request.method in {"POST"}))',
  action: 'block',
  enabled: true,
  phase: CLOUDFLARE_WAF_PHASES.custom,
};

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

function client() {
  return createCloudflareWafClient('zone-id', {
    packageFilter: '@daoyuan/wiki',
    token: TOKEN,
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Cloudflare WAF client', () => {
  it('reads and decodes a phase entrypoint with bearer authentication', async () => {
    const fetchMock = stubFetch(() => jsonResponse(200, {
      success: true,
      errors: [],
      result: {
        id: 'ruleset-id',
        rules: [{ id: 'rule-id', ref: 'third_party_rule' }],
      },
    }));

    await expect(client().readPhase(CLOUDFLARE_WAF_PHASES.custom)).resolves
      .toEqual({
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

    await expect(client().readPhase(CLOUDFLARE_WAF_PHASES.ratelimit))
      .resolves.toBeNull();
  });

  it('patches a rule by stable ruleset and rule identities', async () => {
    const fetchMock = stubFetch(() => jsonResponse(200, {
      success: true,
      errors: [],
      result: {},
    }));

    await client().updateRule('ruleset-id', 'rule-id', RULE);

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.cloudflare.com/client/v4/zones/zone-id/rulesets/ruleset-id/rules/rule-id',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify(cloudflareWafRuleInput(RULE)),
      }),
    );
  });
});
