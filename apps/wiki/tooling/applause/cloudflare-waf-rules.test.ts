import { describe, expect, it } from 'vitest';

import { CLOUDFLARE_WAF_PHASES } from '@daoyuan/cloudflare-waf/rules';

import { applauseCloudflareWafScope } from './cloudflare-waf-rules';

const { toolkit, phases } = applauseCloudflareWafScope;
const custom = CLOUDFLARE_WAF_PHASES.custom;

describe('Applause Cloudflare WAF rules', () => {
  it('retains the method filter and both emergency refs in the custom phase', () => {
    expect(phases).toEqual([custom]);
    const { add } = toolkit.planCloudflareWafRules(custom, []);
    expect(add.map(({ ref, enabled }) => ({ ref, enabled }))).toEqual([
      { ref: 'daoyuan_wiki_applause_method_deny', enabled: true },
      { ref: 'daoyuan_wiki_applause_preview_emergency_stop', enabled: false },
      { ref: 'daoyuan_wiki_applause_production_emergency_stop', enabled: false },
    ]);
    const hostMatch = 'http.host in {"daoyuan.mayuworld.com" "preview.daoyuan.mayuworld.com"}';
    const path = '/api/v1/characters/applause';
    const reads = `http.request.uri.path in {"${path}/quota" "${path}/quota/" `
      + `"${path}/rankings" "${path}/rankings/" "${path}/rankings/weekly" "${path}/rankings/weekly/"}`;
    expect(add[0]?.expression).toBe(
      `(${hostMatch} and http.request.uri.path in {"${path}" "${path}/"} and (not http.request.method in {"POST"})) or `
      + `(${hostMatch} and ${reads} and (not http.request.method in {"GET" "HEAD"}))`,
    );
    expect(add[1]?.expression).toContain('http.host eq "preview.daoyuan.mayuworld.com"');
    expect(add[2]?.expression).toContain('http.host eq "daoyuan.mayuworld.com"');
  });

  it('preserves live emergency state and leaves legacy rate refs unmanaged', () => {
    const liveRules = toolkit.planCloudflareWafRules(custom, []).add.map((rule) => ({
      ...rule,
      id: `cf-${rule.ref}`,
      enabled: true,
    }));
    const plan = toolkit.planCloudflareWafRules(custom, liveRules);
    expect(plan.update).toEqual([]);
    expect(plan.reuse).toHaveLength(3);

    const legacy = [
      { id: 'read', ref: 'daoyuan_wiki_applause_read_rate_limit', enabled: true },
      { id: 'write', ref: 'daoyuan_wiki_applause_write_rate_limit', enabled: true },
    ];
    expect(toolkit.planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.ratelimit, legacy))
      .toEqual({ add: [], update: [], reuse: [] });
    expect(toolkit.cloudflareWafPreservationFingerprint(legacy))
      .not.toBe(toolkit.cloudflareWafPreservationFingerprint([]));
  });
});
