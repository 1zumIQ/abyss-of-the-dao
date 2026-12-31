// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { CLOUDFLARE_WAF_PHASES, cloudflareWafRuleInput, type CloudflareWafRuleState } from '@daoyuan/cloudflare-waf/rules';
import type { CloudflareWafSyncDependencies } from '@daoyuan/cloudflare-waf/sync';
import { createScriptCdnCacheRules } from './script-cdn-cache-rules';
import { syncScriptCdnCacheRules } from './sync-script-cdn-cache';

const cdn = 'https://cdn.daoyuan.mayuworld.com';
const unrelated = { ref: 'unmanaged', id: 'existing-id', enabled: true };
function zone() {
  const cache: CloudflareWafRuleState[] = [unrelated, ...createScriptCdnCacheRules().slice(0, 2)];
  const headers: CloudflareWafRuleState[] = [unrelated];
  const unexpected = async () => { throw new Error('Unexpected ruleset replacement or update'); };
  const rulesets: Record<string, CloudflareWafRuleState[]> = {
    [CLOUDFLARE_WAF_PHASES.cacheSettings]: cache,
    [CLOUDFLARE_WAF_PHASES.responseHeadersTransform]: headers,
  };
  const dependencies: CloudflareWafSyncDependencies = {
    readPhase: async (phase) => ({ id: phase, rules: [...rulesets[phase]!] }),
    addRule: async (id, rule) => { rulesets[id]!.push(cloudflareWafRuleInput(rule)); },
    createPhase: unexpected,
    updateRule: unexpected,
    log: vi.fn(),
  };
  return { dependencies, cache, headers };
}

describe('Scripts CDN policy synchronization', () => {
  it('reports cache and response-header drift without writing', async () => {
    const { dependencies, cache, headers } = zone();
    const result = await syncScriptCdnCacheRules(false, cdn, dependencies);
    expect(result).toMatchObject({
      add: ['daoyuan_scripts_region_policy_cache', 'daoyuan_scripts_region_policy_available', 'daoyuan_scripts_region_policy_restricted'],
      reuse: ['daoyuan_scripts_latest_respect_origin', 'daoyuan_scripts_releases_respect_origin'],
      rulesetExists: true, drift: true, applied: false, verified: false,
    });
    expect(cache).toHaveLength(3);
    expect(headers).toEqual([unrelated]);
  });

  it('reads back both phases, preserves unrelated rules, and converges', async () => {
    const { dependencies, cache, headers } = zone();
    await expect(syncScriptCdnCacheRules(true, cdn, dependencies)).resolves.toMatchObject({ applied: true, verified: true });
    expect(cache).toContainEqual(unrelated);
    expect(headers[0]).toEqual(unrelated);
    for (const [index, state] of (['available', 'restricted'] as const).entries()) {
      const country = state === 'restricted' ? 'ip.src.country eq "CN"' : 'not (ip.src.country eq "CN")';
      expect(headers[index + 1]).toMatchObject({
        ref: 'daoyuan_scripts_region_policy_' + state,
        action: 'rewrite', enabled: true,
        expression: `(http.host eq "cdn.daoyuan.mayuworld.com" and http.request.uri.path eq "/policy/region-availability.json" and ${country})`,
        action_parameters: { headers: {
          'x-daoyuan-region-availability': { operation: 'set', value: state },
          'access-control-allow-origin': { operation: 'set', value: '*' },
          'access-control-expose-headers': { operation: 'set', value: 'X-Daoyuan-Region-Availability' },
          'cache-control': { operation: 'set', value: 'no-store' },
        } },
      });
    }
    await expect(syncScriptCdnCacheRules(false, cdn, dependencies)).resolves.toMatchObject({ drift: false, add: [], update: [] });
  });

  it('creates the Cache Rules ruleset in a zone without one', async () => {
    const { dependencies, cache } = zone();
    const created: unknown[] = [];
    await expect(syncScriptCdnCacheRules(true, cdn, {
      ...dependencies,
      readPhase: async (phase) => (
        phase === CLOUDFLARE_WAF_PHASES.cacheSettings && created.length === 0 ? null : dependencies.readPhase(phase)
      ),
      createPhase: async (phase, rules) => {
        created.push(phase);
        cache.splice(0, cache.length, ...rules.map(cloudflareWafRuleInput));
      },
    })).resolves.toMatchObject({ rulesetExists: false, applied: true, verified: true });
    expect(created).toEqual([CLOUDFLARE_WAF_PHASES.cacheSettings]);
    expect(cache.map(({ ref }) => ref)).toEqual(createScriptCdnCacheRules().map(({ ref }) => ref));
  });

  it('rejects readback when a cache write removes an unmanaged rule', async () => {
    const { dependencies, cache } = zone();
    await expect(syncScriptCdnCacheRules(true, cdn, {
      ...dependencies, addRule: async (_id, rule) => { cache.splice(0, 1, rule); },
    })).rejects.toThrow(/unmanaged/u);
  });

  it('rejects a response transform missing from readback', async () => {
    const { dependencies } = zone();
    await expect(syncScriptCdnCacheRules(true, cdn, {
      ...dependencies,
      addRule: async (id, rule) => {
        if (id === CLOUDFLARE_WAF_PHASES.cacheSettings) await dependencies.addRule(id, rule);
      },
    })).rejects.toThrow(/readback/u);
  });
});
