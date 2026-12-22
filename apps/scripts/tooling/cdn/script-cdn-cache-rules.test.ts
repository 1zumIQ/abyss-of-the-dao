// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { createScriptCdnCacheRules } from './script-cdn-cache-rules';

describe('Scripts CDN Cache Rule contract', () => {
  it('keeps latest and immutable releases eligible while respecting origin TTLs', () => {
    const [latest, releases] = createScriptCdnCacheRules();

    expect(latest).toMatchObject({
      expression: '(http.host eq "cdn.daoyuan.mayuworld.com" and ('
        + 'starts_with(http.request.uri.path, "/scripts/prod/latest/") or '
        + 'starts_with(http.request.uri.path, "/scripts/preview/latest/")))',
      ref: 'daoyuan_scripts_latest_respect_origin',
      action_parameters: {
        cache: true,
        edge_ttl: { mode: 'respect_origin' },
        browser_ttl: { mode: 'respect_origin' },
      },
    });
    expect(releases).toMatchObject({
      expression: '(http.host eq "cdn.daoyuan.mayuworld.com" and ('
        + 'starts_with(http.request.uri.path, "/scripts/prod/releases/") or '
        + 'starts_with(http.request.uri.path, "/scripts/preview/releases/")))',
      ref: 'daoyuan_scripts_releases_respect_origin',
      action_parameters: {
        cache: true,
        edge_ttl: { mode: 'respect_origin' },
        browser_ttl: { mode: 'respect_origin' },
      },
    });
  });

  it('uses a separate edge cache policy for the regional marker', () => {
    expect(createScriptCdnCacheRules().find(({ ref }) => ref === 'daoyuan_scripts_region_policy_cache')).toMatchObject({
      expression: '(http.host eq "cdn.daoyuan.mayuworld.com" and http.request.uri.path eq "/policy/region-availability.json")',
      action_parameters: { cache: true, edge_ttl: { mode: 'respect_origin' }, browser_ttl: { mode: 'bypass_by_default' } },
    });
  });
});
