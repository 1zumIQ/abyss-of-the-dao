// @vitest-environment node

import { describe, expect, it } from 'vitest';

import {
  createScriptCdnCacheRules,
  decodeCloudflareCacheRulesetResponse,
  planScriptCdnCacheRules,
} from './script-cdn-cache-rules';

describe('Scripts CDN Cache Rule contract', () => {
  it('keeps latest and immutable releases eligible while respecting origin TTLs', () => {
    const [latest, releases] = createScriptCdnCacheRules();

    expect(latest).toMatchObject({
      ref: 'daoyuan_scripts_latest_respect_origin',
      action_parameters: {
        cache: true,
        edge_ttl: { mode: 'respect_origin' },
        browser_ttl: { mode: 'respect_origin' },
      },
    });
    expect(releases).toMatchObject({
      ref: 'daoyuan_scripts_releases_respect_origin',
      action_parameters: {
        cache: true,
        edge_ttl: { mode: 'respect_origin' },
        browser_ttl: { mode: 'respect_origin' },
      },
    });
    expect(releases?.expression).toContain('/scripts/prod/releases/');
    expect(releases?.expression).toContain('/scripts/preview/releases/');
  });

  it('uses a separate edge cache policy for the regional marker', () => {
    expect(createScriptCdnCacheRules().find(({ ref }) => ref === 'daoyuan_scripts_region_policy_cache')).toMatchObject({
      expression: '(http.host eq "cdn.daoyuan.mayuworld.com" and http.request.uri.path eq "/policy/region-availability.json")',
      action_parameters: { cache: true, edge_ttl: { mode: 'respect_origin' }, browser_ttl: { mode: 'bypass_by_default' } },
    });
  });

  it('adds the missing release and policy rules without replacing the existing latest rule', () => {
    const desired = createScriptCdnCacheRules();
    const currentLatest = { ...desired[0]!, id: 'latest-rule-id' };
    const plan = planScriptCdnCacheRules([currentLatest], desired);

    expect(plan.reuse).toEqual([currentLatest]);
    expect(plan.add).toEqual(desired.slice(1));
    expect(plan.update).toEqual([]);
  });

  it('decodes unrelated provider rules before planning managed rules', () => {
    const desired = createScriptCdnCacheRules();
    const ruleset = decodeCloudflareCacheRulesetResponse({
      success: true,
      errors: [],
      result: {
        id: 'ruleset-id',
        rules: [
          {
            id: 'bypass-rule-id',
            action: 'set_cache_settings',
            action_parameters: { cache: false },
            description: 'Bypass cache for authenticated requests',
            enabled: true,
            expression: 'http.cookie contains "session="',
            ref: 'unmanaged_cache_bypass',
          },
          { ...desired[0], id: 'latest-rule-id' },
        ],
      },
    });

    expect(ruleset.rules).toHaveLength(2);
    expect(planScriptCdnCacheRules(ruleset.rules, desired)).toMatchObject({
      add: desired.slice(1),
      reuse: [{ id: 'latest-rule-id', ref: desired[0]?.ref }],
      update: [],
    });
  });

  it('rejects an invalid rule only when its ref is managed', () => {
    const desired = createScriptCdnCacheRules();
    const ruleset = decodeCloudflareCacheRulesetResponse({
      success: true,
      errors: [],
      result: {
        id: 'ruleset-id',
        rules: [{
          ...desired[0],
          id: 'latest-rule-id',
          action_parameters: { cache: true },
        }],
      },
    });

    expect(() => planScriptCdnCacheRules(ruleset.rules, desired))
      .toThrow(`Invalid managed Cloudflare Cache Rule: ${desired[0]?.ref}`);
  });

  it('rejects unsuccessful provider responses', () => {
    expect(() => decodeCloudflareCacheRulesetResponse({
      success: false,
      errors: [{ code: 1000, message: 'invalid rule' }],
      result: { id: 'ruleset-id', rules: [] },
    })).toThrow('1000: invalid rule');
  });
});
