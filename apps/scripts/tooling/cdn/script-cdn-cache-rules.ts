import { z } from 'zod';

import {
  planCloudflareRules,
  type CloudflareWafRuleState,
} from '@daoyuan/cloudflare-waf/rules';
import { stableSerialize } from '@daoyuan/cloudflare-waf/fingerprint';
import { markerExpression } from './script-cdn-region-rules';
import { DEFAULT_SCRIPT_CDN_ORIGIN } from './script-cdn-delivery';

const cacheTtlSchema = z.object({
  mode: z.string(),
}).loose();

const cacheRuleSchema = z.object({
  id: z.string().min(1).optional(),
  action: z.literal('set_cache_settings'),
  action_parameters: z.object({
    cache: z.boolean(),
    edge_ttl: cacheTtlSchema,
    browser_ttl: cacheTtlSchema,
  }).loose(),
  description: z.string(),
  enabled: z.boolean(),
  expression: z.string(),
  ref: z.string().min(1),
}).loose();

export type ScriptCdnCacheRule = z.output<typeof cacheRuleSchema>;

const RULE_REFS = Object.freeze({
  latest: 'daoyuan_scripts_latest_respect_origin',
  releases: 'daoyuan_scripts_releases_respect_origin',
} as const);

function cacheRule(
  ref: string,
  description: string,
  expression: string,
  browserMode = 'respect_origin',
): ScriptCdnCacheRule {
  return {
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
): readonly ScriptCdnCacheRule[] {
  const hostname = cdnHostname(assetOrigin);
  const hostExpression = `http.host eq ${JSON.stringify(hostname)}`;
  return Object.freeze([
    cacheRule(
      RULE_REFS.latest,
      'Respect origin cache policy for mutable Scripts latest assets',
      `(${hostExpression} and (`
        + 'starts_with(http.request.uri.path, "/scripts/prod/latest/") or '
        + 'starts_with(http.request.uri.path, "/scripts/preview/latest/")))'
    ),
    cacheRule(
      RULE_REFS.releases,
      'Cache every immutable Scripts release asset type',
      `(${hostExpression} and (`
        + 'starts_with(http.request.uri.path, "/scripts/prod/releases/") or '
        + 'starts_with(http.request.uri.path, "/scripts/preview/releases/")))'
    ),
    cacheRule(
      'daoyuan_scripts_region_policy_cache',
      'Cache the shared Scripts CDN regional marker at the edge',
      `(${markerExpression(hostname)})`,
      'bypass_by_default',
    ),
  ]);
}

export function planScriptCdnCacheRules(
  currentRules: readonly CloudflareWafRuleState[],
  desiredRules = createScriptCdnCacheRules(),
) {
  return planCloudflareRules(currentRules, desiredRules, {
    label: 'Cloudflare Cache Rule',
    decode: decodeManagedCacheRule,
    fingerprint: cacheRuleFingerprint,
  });
}

function decodeManagedCacheRule(
  rule: CloudflareWafRuleState,
  ref: string,
): ScriptCdnCacheRule {
  const decoded = cacheRuleSchema.safeParse(rule);
  if (decoded.success) return decoded.data;
  throw new Error(`Invalid managed Cloudflare Cache Rule: ${ref}`, {
    cause: decoded.error,
  });
}

export function scriptCdnCacheRuleInput(
  rule: ScriptCdnCacheRule,
): Omit<ScriptCdnCacheRule, 'id'> {
  return {
    action: rule.action,
    action_parameters: rule.action_parameters,
    description: rule.description,
    enabled: rule.enabled,
    expression: rule.expression,
    ref: rule.ref,
  };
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

function cacheRuleFingerprint(rule: ScriptCdnCacheRule): string {
  return stableSerialize(scriptCdnCacheRuleInput(rule));
}

