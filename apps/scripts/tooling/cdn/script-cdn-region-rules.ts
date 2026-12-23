import { CLOUDFLARE_WAF_PHASES, type CloudflareWafDesiredRule } from '@daoyuan/cloudflare-waf/rules';
import { REGIONAL_AVAILABILITY_PATH } from '@daoyuan/embed/host/regional-availability';
import { REGIONAL_AVAILABILITY_HEADER } from '@daoyuan/embed/protocol/regional-availability';

/** The marker's object key: the path its readers probe, without the leading slash. */
export const REGION_MARKER_KEY = REGIONAL_AVAILABILITY_PATH.slice(1);
export const REGION_MARKER_CACHE_CONTROL = 'public, max-age=0, s-maxage=3600';

export function markerExpression(hostname: string) {
  return `http.host eq ${JSON.stringify(hostname)} and http.request.uri.path eq "${REGIONAL_AVAILABILITY_PATH}"`;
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
      [REGIONAL_AVAILABILITY_HEADER]: { operation: 'set', value: state },
      'access-control-allow-origin': { operation: 'set', value: '*' },
      'access-control-expose-headers': { operation: 'set', value: 'X-Daoyuan-Region-Availability' },
      'cache-control': { operation: 'set', value: 'no-store' },
    } },
  }));
}
