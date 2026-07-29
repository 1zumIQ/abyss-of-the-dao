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

  it('adds the missing release rule without replacing the existing latest rule', () => {
    const desired = createScriptCdnCacheRules();
    const currentLatest = { ...desired[0]!, id: 'latest-rule-id' };
    const plan = planScriptCdnCacheRules([currentLatest], desired);

    expect(plan.reuse).toEqual([currentLatest]);
    expect(plan.add).toEqual([desired[1]]);
    expect(plan.update).toEqual([]);
  });

  it('decodes provider JSON from unknown and rejects unsuccessful responses', () => {
    const desired = createScriptCdnCacheRules();
    expect(decodeCloudflareCacheRulesetResponse({
      success: true,
      errors: [],
      result: {
        id: 'ruleset-id',
        rules: [{ ...desired[0], id: 'latest-rule-id' }],
      },
    }).id).toBe('ruleset-id');

    expect(() => decodeCloudflareCacheRulesetResponse({
      success: false,
      errors: [{ code: 1000, message: 'invalid rule' }],
      result: { id: 'ruleset-id', rules: [] },
    })).toThrow('1000: invalid rule');
  });
});
