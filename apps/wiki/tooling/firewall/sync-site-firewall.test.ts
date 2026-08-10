import { describe, expect, it, vi, type Mock } from 'vitest';

import { cloudflareWafRuleInput } from '@daoyuan/cloudflare-waf/rules';

import {
  CLOUDFLARE_WAF_PHASES,
  createCloudflareWafRules,
  type CloudflareWafRuleState,
  type CloudflareWafRuleset,
} from './cloudflare-waf-rules';
import {
  syncSiteCloudflareWaf,
  type SiteFirewallSyncDependencies,
} from './sync-site-firewall';

// An applause-managed ref is unmanaged from the site firewall's perspective;
// the site sync must preserve it untouched.
const UNRELATED_CLOUDFLARE_RULE: CloudflareWafRuleState = {
  id: 'cf-daoyuan_wiki_applause_method_deny',
  ref: 'daoyuan_wiki_applause_method_deny',
  expression: 'http.request.uri.path eq "/api/v1/characters/applause"',
  action: 'block',
  enabled: true,
};

function convergedCloudflareRules(): CloudflareWafRuleState[] {
  return createCloudflareWafRules().map((rule) => ({
    id: `cf-${rule.ref}`,
    ...cloudflareWafRuleInput(rule),
  }));
}

function cloudflareRuleset(
  rules: CloudflareWafRuleState[],
): CloudflareWafRuleset {
  return { id: 'ruleset-http_request_firewall_custom', rules };
}

function cloudflareDependencies(
  readQueue: Array<CloudflareWafRuleset | null>,
): SiteFirewallSyncDependencies & {
  createPhase: Mock;
  addRule: Mock;
  updateRule: Mock;
  log: Mock;
} {
  return {
    readPhase: vi.fn(async () => {
      const value = readQueue.shift();
      if (value === undefined) throw new Error('Unexpected phase read');
      return value;
    }),
    createPhase: vi.fn(),
    addRule: vi.fn(),
    updateRule: vi.fn(),
    log: vi.fn(),
  };
}

describe('site Cloudflare WAF synchronization', () => {
  it('keeps the default dry run read-only', async () => {
    const deps = cloudflareDependencies([
      cloudflareRuleset([{
        ...convergedCloudflareRules()[0]!,
        enabled: false,
      }]),
    ]);

    await syncSiteCloudflareWaf(false, deps);

    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('1 to update'));
    expect(deps.createPhase).not.toHaveBeenCalled();
    expect(deps.updateRule).not.toHaveBeenCalled();
    expect(deps.addRule).not.toHaveBeenCalled();
  });

  it('adds the managed rule to an existing ruleset and verifies readback', async () => {
    const before = [UNRELATED_CLOUDFLARE_RULE];
    const readback = [
      UNRELATED_CLOUDFLARE_RULE,
      ...convergedCloudflareRules(),
    ];
    const deps = cloudflareDependencies([
      cloudflareRuleset(before),
      cloudflareRuleset(readback),
    ]);

    await syncSiteCloudflareWaf(true, deps);

    expect(deps.addRule).toHaveBeenCalledWith(
      'ruleset-http_request_firewall_custom',
      expect.objectContaining({
        ref: 'daoyuan_wiki_site_geo_redirect',
        action: 'redirect',
      }),
    );
    expect(deps.createPhase).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith(
      expect.stringContaining('Applied and verified'),
    );
  });

  it('creates the phase when the custom ruleset is absent', async () => {
    const deps = cloudflareDependencies([
      null,
      cloudflareRuleset(convergedCloudflareRules()),
    ]);

    await syncSiteCloudflareWaf(true, deps);

    expect(deps.createPhase).toHaveBeenCalledWith(
      CLOUDFLARE_WAF_PHASES.custom,
      createCloudflareWafRules(),
    );
    expect(deps.log).toHaveBeenCalledWith(
      expect.stringContaining('Applied and verified'),
    );
  });

  it('rejects a readback that changes an unmanaged rule', async () => {
    const deps = cloudflareDependencies([
      cloudflareRuleset([UNRELATED_CLOUDFLARE_RULE]),
      cloudflareRuleset([
        { ...UNRELATED_CLOUDFLARE_RULE, enabled: false },
        ...convergedCloudflareRules(),
      ]),
    ]);

    await expect(syncSiteCloudflareWaf(true, deps))
      .rejects.toThrow('changed an unmanaged rule');
  });

  it('rejects a readback that drifts from the repository contract', async () => {
    const deps = cloudflareDependencies([
      cloudflareRuleset([UNRELATED_CLOUDFLARE_RULE]),
      cloudflareRuleset([
        UNRELATED_CLOUDFLARE_RULE,
        { ...convergedCloudflareRules()[0]!, enabled: false },
      ]),
    ]);

    await expect(syncSiteCloudflareWaf(true, deps))
      .rejects.toThrow('readback does not match the repository contract');
  });
});
