import { z } from 'zod';

import { DEFAULT_SCRIPT_CDN_ORIGIN } from './build-script-assets';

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

const cloudflareCacheRuleSchema = z.object({
  id: z.string().min(1).optional(),
  ref: z.string().min(1).optional(),
}).loose();

const cloudflareErrorSchema = z.object({
  code: z.union([z.number(), z.string()]).optional(),
  message: z.string().optional(),
}).loose();

const cacheRulesetSchema = z.object({
  id: z.string().min(1),
  rules: z.array(cloudflareCacheRuleSchema),
}).loose();

const cacheRulesetResponseSchema = z.object({
  success: z.boolean(),
  errors: z.array(cloudflareErrorSchema).default([]),
  result: cacheRulesetSchema,
}).loose();

const cloudflareResponseSchema = z.object({
  success: z.boolean(),
  errors: z.array(cloudflareErrorSchema).default([]),
  result: z.unknown().optional(),
}).loose();

export type ScriptCdnCacheRule = z.infer<typeof cacheRuleSchema>;
export type CloudflareCacheRule = z.infer<typeof cloudflareCacheRuleSchema>;
export type ScriptCdnCacheRuleset = z.infer<typeof cacheRulesetSchema>;
export type CloudflareCacheRulesResponse = z.infer<typeof cloudflareResponseSchema>;

export type ScriptCdnCacheRulePlan = Readonly<{
  add: readonly ScriptCdnCacheRule[];
  reuse: readonly ScriptCdnCacheRule[];
  update: readonly Readonly<{
    id: string;
    current: ScriptCdnCacheRule;
    desired: ScriptCdnCacheRule;
  }>[];
}>;

const RULE_REFS = Object.freeze({
  latest: 'daoyuan_scripts_latest_respect_origin',
  releases: 'daoyuan_scripts_releases_respect_origin',
} as const);

function cacheRule(
  ref: string,
  description: string,
  expression: string,
): ScriptCdnCacheRule {
  return {
    action: 'set_cache_settings',
    action_parameters: {
      cache: true,
      edge_ttl: { mode: 'respect_origin' },
      browser_ttl: { mode: 'respect_origin' },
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
  ]);
}

export function decodeCloudflareCacheRulesetResponse(
  input: unknown,
): ScriptCdnCacheRuleset {
  const response = cacheRulesetResponseSchema.parse(input);
  assertCloudflareCacheRulesSucceeded(response);
  return response.result;
}

export function assertCloudflareCacheRulesResponse(input: unknown): void {
  assertCloudflareCacheRulesSucceeded(decodeCloudflareCacheRulesResponse(input));
}

export function decodeCloudflareCacheRulesResponse(
  input: unknown,
): CloudflareCacheRulesResponse {
  return cloudflareResponseSchema.parse(input);
}

export function planScriptCdnCacheRules(
  currentRules: readonly CloudflareCacheRule[],
  desiredRules = createScriptCdnCacheRules(),
): ScriptCdnCacheRulePlan {
  const add: ScriptCdnCacheRule[] = [];
  const reuse: ScriptCdnCacheRule[] = [];
  const update: Array<{
    id: string;
    current: ScriptCdnCacheRule;
    desired: ScriptCdnCacheRule;
  }> = [];

  for (const desired of desiredRules) {
    const matches = currentRules.filter(({ ref }) => ref === desired.ref);
    if (matches.length > 1) {
      throw new Error(`Duplicate Cloudflare Cache Rule ref: ${desired.ref}`);
    }
    const providerRule = matches[0];
    if (!providerRule) {
      add.push(desired);
      continue;
    }
    const current = decodeManagedCacheRule(providerRule, desired.ref);
    if (cacheRuleFingerprint(current) === cacheRuleFingerprint(desired)) {
      reuse.push(current);
      continue;
    }
    if (!current.id) {
      throw new Error(`Cloudflare Cache Rule cannot be updated without an ID: ${desired.ref}`);
    }
    update.push({ id: current.id, current, desired });
  }

  return Object.freeze({ add, reuse, update });
}

function decodeManagedCacheRule(
  rule: CloudflareCacheRule,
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

function assertCloudflareCacheRulesSucceeded({
  success,
  errors,
}: z.infer<typeof cloudflareResponseSchema>): void {
  if (success) return;
  const details = errors
    .map(({ code, message }) => [code, message].filter(Boolean).join(': '))
    .filter(Boolean)
    .join('; ');
  throw new Error(`Cloudflare Cache Rules request failed${details ? `: ${details}` : ''}`);
}

function cacheRuleFingerprint(rule: ScriptCdnCacheRule): string {
  return stableSerialize(scriptCdnCacheRuleInput(rule));
}

function stableSerialize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Readonly<Record<string, unknown>>;
    return `{${Object.keys(record).sort().map((key) => (
      `${JSON.stringify(key)}:${stableSerialize(record[key])}`
    )).join(',')}}`;
  }
  return JSON.stringify(value);
}
