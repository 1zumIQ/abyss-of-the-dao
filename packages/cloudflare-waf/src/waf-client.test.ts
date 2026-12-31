import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inspect } from 'node:util';

import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';

import {
  CLOUDFLARE_WAF_PHASES,
  type CloudflareWafDesiredRule,
} from '@daoyuan/cloudflare-waf/rules';
import { createCloudflareWafClient, readWranglerAuthToken } from '@daoyuan/cloudflare-waf/waf-client';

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

const RULE_PAYLOAD = {
  ref: 'fixture_method_deny',
  description: 'Fixture method deny',
  expression: '(http.host eq "daoyuan.mayuworld.com" '
    + 'and (not http.request.method in {"POST"}))',
  action: 'block',
  enabled: true,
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

  it.each([true, false])('creates a phase entrypoint with enabled=%s', async (enabled) => {
    const fetchMock = stubFetch((_url, init) => {
      expect(JSON.parse(String(init.body)) as unknown).toEqual({
        rules: [{ ...RULE_PAYLOAD, enabled }],
      });
      return jsonResponse(200, {
        success: true,
        errors: [],
        result: {},
      });
    });

    await client().createPhase(CLOUDFLARE_WAF_PHASES.custom, [{ ...RULE, enabled }]);

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.cloudflare.com/client/v4/zones/zone-id/rulesets/phases/http_request_firewall_custom/entrypoint',
      expect.objectContaining({
        method: 'PUT',
        headers: {
          Authorization: 'Bearer cf-token',
          'Content-Type': 'application/json',
        },
      }),
    );
  });

  it.each([true, false])('adds and updates enabled=%s rules on their ruleset paths', async (enabled) => {
    const fetchMock = stubFetch((_url, init) => {
      expect(JSON.parse(String(init.body)) as unknown).toEqual({ ...RULE_PAYLOAD, enabled });
      return jsonResponse(200, {
        success: true,
        errors: [],
        result: {},
      });
    });

    await client().addRule('ruleset-id', { ...RULE, enabled });
    await client().updateRule('ruleset-id', 'rule-id', { ...RULE, enabled });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.cloudflare.com/client/v4/zones/zone-id/rulesets/ruleset-id/rules',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer cf-token',
          'Content-Type': 'application/json',
        },
      }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.cloudflare.com/client/v4/zones/zone-id/rulesets/ruleset-id/rules/rule-id',
      expect.objectContaining({
        method: 'PATCH',
        headers: {
          Authorization: 'Bearer cf-token',
          'Content-Type': 'application/json',
        },
      }),
    );
  });

  it('throws the provider error details on a failed request', async () => {
    stubFetch(() => jsonResponse(403, {
      success: false,
      errors: [{ code: 10000, message: 'forbidden' }],
    }));

    await expect(client().readPhase(CLOUDFLARE_WAF_PHASES.custom))
      .rejects.toMatchObject({ status: 403, message: 'Cloudflare WAF request failed (403): 10000: forbidden' });
  });

  it('names the fields of a ruleset it does not recognize', async () => {
    stubFetch(() => jsonResponse(200, { success: true, result: { id: 'ruleset-id', rules: 'none' } }));
    await expect(client().readPhase(CLOUDFLARE_WAF_PHASES.custom))
      .rejects.toMatchObject({ cause: { issues: [{ path: ['rules'] }] } });
  });

  it('throws on unreadable JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => 'not json',
    } as Response)));

    await expect(client().readPhase(CLOUDFLARE_WAF_PHASES.custom))
      .rejects.toThrow('unreadable JSON');
  });

  it('names the Cloudflare product a failed request belongs to', async () => {
    stubFetch(() => jsonResponse(500, { success: true, errors: [] }));

    await expect(client().readPhase(CLOUDFLARE_WAF_PHASES.cacheSettings))
      .rejects.toThrow('Cloudflare Cache request failed (500)');
    await expect(client().readPhase(CLOUDFLARE_WAF_PHASES.custom))
      .rejects.toThrow('Cloudflare WAF request failed (500)');
  });
});

describe('Wrangler token', () => {
  it('comes from the login the given environment reaches', async () => {
    const bin = await mkdtemp(path.join(tmpdir(), 'wrangler-token-'));
    try {
      const pnpm = path.join(bin, 'pnpm');
      await writeFile(pnpm, '#!/bin/sh\nprintf \'{"value":"%s for %s"}\' "$FIXTURE_TOKEN" "$2"\n');
      await chmod(pnpm, 0o755);

      await expect(readWranglerAuthToken('@daoyuan/scripts', { PATH: bin, FIXTURE_TOKEN: 'login' }))
        .resolves.toBe('login for @daoyuan/scripts');
      await writeFile(pnpm, '#!/bin/sh\nprintf \'{}\'\n');
      await expect(readWranglerAuthToken('@daoyuan/scripts', { PATH: bin })).rejects.toThrow('Unable to read');
      for (const [script, reason] of [
        ['echo cf-secret-token', 'not JSON'],
        ['echo cf-secret-token >&2; exit 3', 'exit code 3'],
      ] as const) {
        await writeFile(pnpm, `#!/bin/sh\n${script}\n`);
        const failure = await readWranglerAuthToken('@daoyuan/scripts', { PATH: bin }).catch((error: unknown) => error as Error);
        expect(failure).toMatchObject({ message: expect.stringContaining(reason) });
        expect(inspect(failure)).not.toContain('cf-secret-token');
      }
      await expect(readWranglerAuthToken('@daoyuan/scripts', { PATH: path.join(bin, 'empty') })).rejects.toThrow('ENOENT');
    } finally {
      await rm(bin, { recursive: true });
    }
  });
});
