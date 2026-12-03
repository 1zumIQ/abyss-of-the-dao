// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { cloudflareWafRuleInput, type CloudflareWafRuleState } from '@daoyuan/cloudflare-waf/rules';
import { createScriptCdnCacheRules } from './script-cdn-cache-rules';
import { syncScriptCdnCacheRules, type ScriptCdnCacheSyncDependencies } from './sync-script-cdn-cache';

const cdn = 'https://cdn.daoyuan.mayuworld.com';
const unrelated = { ref: 'unmanaged', id: 'existing-id', enabled: true };
function zone() {
  const cache: CloudflareWafRuleState[] = [unrelated, ...createScriptCdnCacheRules().slice(0, 2)];
  const headers: CloudflareWafRuleState[] = [unrelated];
  const unexpected = async () => { throw new Error('Unexpected ruleset replacement or update'); };
  const dependencies: ScriptCdnCacheSyncDependencies = {
    readRuleset: async () => ({ id: 'cache', rules: [...cache] }),
    addRule: async (_id, rule) => { cache.push(rule); },
    createRuleset: unexpected,
    updateRule: unexpected,
    log: vi.fn(),
    transforms: {
      readPhase: async (phase) => {
        expect(phase).toBe('http_response_headers_transform');
        return { id: 'headers', rules: [...headers] };
      },
      addRule: async (_id, rule) => { headers.push(cloudflareWafRuleInput(rule)); },
      createPhase: unexpected,
      updateRule: unexpected,
      log: vi.fn(),
    },
  };
  return { dependencies, cache, headers };
}

describe('Scripts CDN policy synchronization', () => {
  it('reports cache and response-header drift without writing', async () => {
    const { dependencies, cache, headers } = zone();
    const result = await syncScriptCdnCacheRules(false, cdn, dependencies);
    expect(result).toMatchObject({
      add: ['daoyuan_scripts_region_policy_cache', 'daoyuan_scripts_region_policy_available', 'daoyuan_scripts_region_policy_restricted'],
      drift: true, applied: false, verified: false,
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

  it('rejects readback when a cache write removes an unmanaged rule', async () => {
    const { dependencies, cache } = zone();
    await expect(syncScriptCdnCacheRules(true, cdn, {
      ...dependencies, addRule: async (_id, rule) => { cache.splice(0, 1, rule); },
    })).rejects.toThrow(/unmanaged/u);
  });

  it('rejects a response transform missing from readback', async () => {
    const { dependencies } = zone();
    await expect(syncScriptCdnCacheRules(true, cdn, {
      ...dependencies, transforms: { ...dependencies.transforms, addRule: async () => undefined },
    })).rejects.toThrow(/readback/u);
  });
});
