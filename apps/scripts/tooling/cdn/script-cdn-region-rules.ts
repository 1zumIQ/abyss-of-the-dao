import { CLOUDFLARE_WAF_PHASES, type CloudflareWafDesiredRule } from '@daoyuan/cloudflare-waf/rules';

export const REGION_MARKER_KEY = 'policy/region-availability.json';
export const REGION_MARKER_CACHE_CONTROL = 'public, max-age=0, s-maxage=3600';

export function markerExpression(hostname: string) {
  return `http.host eq ${JSON.stringify(hostname)} and http.request.uri.path eq "/${REGION_MARKER_KEY}"`;
}

export function createScriptCdnRegionRules(hostname: string): CloudflareWafDesiredRule[] {
  const country = 'ip.src.country eq "CN"';
  return (['available', 'restricted'] as const).map((state) => ({
    phase: CLOUDFLARE_WAF_PHASES.responseHeadersTransform,
    action: 'rewrite', enabled: true,
    ref: `daoyuan_scripts_region_policy_${state}`,
    description: `Mark Scripts CDN regional availability as ${state}`,
    expression: `(${markerExpression(hostname)} and ${state === 'restricted' ? country : `not (${country})`})`,
    action_parameters: { headers: {
      'x-daoyuan-region-availability': { operation: 'set', value: state },
      'access-control-allow-origin': { operation: 'set', value: '*' },
      'access-control-expose-headers': { operation: 'set', value: 'X-Daoyuan-Region-Availability' },
      'cache-control': { operation: 'set', value: 'no-store' },
    } },
  }));
}
