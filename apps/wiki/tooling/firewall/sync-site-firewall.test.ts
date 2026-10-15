import { describe, expect, it, vi } from 'vitest';

import {
  CLOUDFLARE_WAF_PHASES,
  cloudflareWafRuleInput,
  type CloudflareWafPhase,
  type CloudflareWafRuleset,
} from '@daoyuan/cloudflare-waf/rules';
import type { CloudflareWafSyncDependencies } from '@daoyuan/cloudflare-waf/sync';

import { CLOUDFLARE_WAF_RULE_REFS } from './cloudflare-waf-rules';
import { runSiteFirewallSync } from './sync-site-firewall';

function phaseBoundary() {
  const rulesets = new Map<CloudflareWafPhase, CloudflareWafRuleset>();
  const dependencies: CloudflareWafSyncDependencies = {
    readPhase: vi.fn<CloudflareWafSyncDependencies['readPhase']>(async (phase) => rulesets.get(phase) ?? null),
    createPhase: vi.fn<CloudflareWafSyncDependencies['createPhase']>(async (phase, rules) => {
      rulesets.set(phase, {
        id: 'site-ruleset',
        rules: rules.map((rule) => ({ id: `cf-${rule.ref}`, ...cloudflareWafRuleInput(rule) })),
      });
    }),
    addRule: async () => { throw new Error('Unexpected existing-ruleset mutation'); },
    updateRule: async () => { throw new Error('Unexpected existing-ruleset mutation'); },
    log: () => undefined,
  };
  return { dependencies, rulesets };
}

describe('site firewall synchronization', () => {
  it('requires a zone id before contacting Cloudflare', async () => {
    const { dependencies } = phaseBoundary();

    await expect(runSiteFirewallSync(false, ' ', dependencies))
      .rejects.toThrow(/zone-id/u);
    expect(dependencies.readPhase).not.toHaveBeenCalled();
  });

  it('plans the site redirect without writing during a dry run', async () => {
    const { dependencies, rulesets } = phaseBoundary();

    await runSiteFirewallSync(false, 'zone-id', dependencies);

    expect(dependencies.readPhase).toHaveBeenCalledWith(CLOUDFLARE_WAF_PHASES.redirect);
    expect(dependencies.createPhase).not.toHaveBeenCalled();
    expect(rulesets.size).toBe(0);
  });

  it('applies and verifies the site redirect through the shared synchronization', async () => {
    const { dependencies, rulesets } = phaseBoundary();

    await runSiteFirewallSync(true, 'zone-id', dependencies);

    expect([...rulesets.keys()]).toEqual([CLOUDFLARE_WAF_PHASES.redirect]);
    expect(rulesets.get(CLOUDFLARE_WAF_PHASES.redirect)?.rules).toEqual([
      expect.objectContaining({
        ref: CLOUDFLARE_WAF_RULE_REFS.geoRedirect,
        action: 'redirect',
        action_parameters: {
          from_value: {
            status_code: 302,
            target_url: { value: 'https://status.daoyuan.mayuworld.com' },
            preserve_query_string: false,
          },
        },
      }),
    ]);
  });
});
