import { CLOUDFLARE_WAF_PHASES, type CloudflareWafDesiredRule } from '@daoyuan/cloudflare-waf/rules';
import {
  SCRIPT_CHANNELS,
  scriptLatestPrefix,
  scriptReleasePrefix,
  type ScriptChannel,
} from '../release/script-release-manifest';
import { markerExpression } from './script-cdn-region-rules';
import { DEFAULT_SCRIPT_CDN_ORIGIN } from './script-cdn-delivery';

const RULE_REFS = Object.freeze({
  latest: 'daoyuan_scripts_latest_respect_origin',
  releases: 'daoyuan_scripts_releases_respect_origin',
} as const);

function cacheRule(
  ref: string,
  description: string,
  expression: string,
  browserMode = 'respect_origin',
): CloudflareWafDesiredRule {
  return {
    phase: CLOUDFLARE_WAF_PHASES.cacheSettings,
    action: 'set_cache_settings',
    action_parameters: {
      cache: true,
      edge_ttl: { mode: 'respect_origin' },
      browser_ttl: { mode: browserMode },
    },
    description,
    enabled: true,
    expression,
    ref,
  };
}

export function createScriptCdnCacheRules(
  assetOrigin = DEFAULT_SCRIPT_CDN_ORIGIN,
): readonly CloudflareWafDesiredRule[] {
  const hostname = cdnHostname(assetOrigin);
  return Object.freeze([
    cacheRule(
      RULE_REFS.latest,
      'Respect origin cache policy for mutable Scripts latest assets',
      channelPathExpression(hostname, scriptLatestPrefix),
    ),
    cacheRule(
      RULE_REFS.releases,
      'Cache every immutable Scripts release asset type',
      channelPathExpression(hostname, (channel) => scriptReleasePrefix(channel)),
    ),
    cacheRule(
      'daoyuan_scripts_region_policy_cache',
      'Cache the shared Scripts CDN regional marker at the edge',
      `(${markerExpression(hostname)})`,
      'bypass_by_default',
    ),
  ]);
}

/** Matches one key prefix of every channel, so a new channel cannot publish outside its rule. */
function channelPathExpression(hostname: string, prefix: (channel: ScriptChannel) => string): string {
  const paths = SCRIPT_CHANNELS
    .map((channel) => `starts_with(http.request.uri.path, "/${prefix(channel)}/")`)
    .join(' or ');
  return `(http.host eq ${JSON.stringify(hostname)} and (${paths}))`;
}

function cdnHostname(assetOrigin: string): string {
  const url = new URL(assetOrigin);
  if (
    url.protocol !== 'https:'
    || url.username
    || url.password
    || url.pathname !== '/'
    || url.search
    || url.hash
  ) {
    throw new Error('Script CDN Cache Rules require a canonical HTTPS asset origin');
  }
  return url.hostname;
}
