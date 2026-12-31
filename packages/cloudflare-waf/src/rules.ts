import * as z from 'zod';

import { rawFirewallFingerprint } from '@daoyuan/cloudflare-waf/fingerprint';

export const CLOUDFLARE_WAF_PHASES = Object.freeze({
  custom: 'http_request_firewall_custom',
  ratelimit: 'http_ratelimit',
  // Redirect rules (Single Redirects) live in their own phase; the redirect
  // action is rejected by the API in http_request_firewall_custom (error
  // 20016), and http_request_redirect does not exist at zone level. The
  // documented zone-level redirect phase is http_request_dynamic_redirect.
  redirect: 'http_request_dynamic_redirect',
  responseHeadersTransform: 'http_response_headers_transform',
  cacheSettings: 'http_request_cache_settings',
} as const);

export type CloudflareWafPhase =
  (typeof CLOUDFLARE_WAF_PHASES)[keyof typeof CLOUDFLARE_WAF_PHASES];

/** The Cloudflare product a phase belongs to, for messages. */
export function cloudflareRulesService(phase: CloudflareWafPhase): string {
  return phase === CLOUDFLARE_WAF_PHASES.cacheSettings ? 'Cloudflare Cache' : 'Cloudflare WAF';
}

const cloudflareErrorSchema = z.object({
  code: z.union([z.number(), z.string()]).optional(),
  message: z.string().optional(),
}).loose();

export const cloudflareRulesResponseSchema = z.object({
  success: z.boolean(),
  errors: z.array(cloudflareErrorSchema).default([]),
  result: z.unknown().optional(),
}).loose();

const cloudflareRateLimitSchema = z.object({
  characteristics: z.array(z.string().min(1)).min(1),
  period: z.number().int().positive(),
  requests_per_period: z.number().int().positive(),
  mitigation_timeout: z.number().int().positive(),
}).loose();

const ruleFields = z.object({
  id: z.string().min(1).optional(),
  ref: z.string().min(1),
  description: z.string(),
  expression: z.string().min(1),
  enabled: z.boolean(),
});

const wafBlockRuleSchema = ruleFields.extend({ action: z.literal('block') }).loose();
const wafRedirectRuleSchema = ruleFields.extend({
  action: z.literal('redirect'),
  action_parameters: z.object({
    from_value: z.object({
      status_code: z.number().int(),
      // Static redirect target; the Rulesets API accepts `value` (or
      // `expression` for dynamic URLs), not `url`. A static value redirects
      // to the exact URL — the original path suffix is not appended (verified
      // against the live zone on 2026-08-11).
      target_url: z.object({
        value: z.string().min(1),
      }).loose(),
      preserve_query_string: z.boolean().optional(),
    }).loose(),
  }).loose(),
}).loose();

const headerOperation = z.union([
  z.strictObject({ operation: z.enum(['set', 'add']), value: z.string() }),
  z.strictObject({ operation: z.enum(['set', 'add']), expression: z.string().min(1) }),
  z.strictObject({ operation: z.literal('remove') }),
]);

const wafRewriteRuleSchema = wafBlockRuleSchema.extend({
  action: z.literal('rewrite'),
  action_parameters: z.object({ headers: z.record(z.string().regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u), headerOperation) }),
});

const wafRateLimitRuleSchema = wafBlockRuleSchema.extend({ ratelimit: cloudflareRateLimitSchema });

const cacheTtlSchema = z.looseObject({ mode: z.string() });
const cacheRuleSchema = ruleFields.extend({
  action: z.literal('set_cache_settings'),
  action_parameters: z.looseObject({
    cache: z.boolean(),
    edge_ttl: cacheTtlSchema,
    browser_ttl: cacheTtlSchema,
  }),
}).loose();

const rulesByPhase = {
  [CLOUDFLARE_WAF_PHASES.ratelimit]: wafRateLimitRuleSchema,
  [CLOUDFLARE_WAF_PHASES.redirect]: wafRedirectRuleSchema,
  [CLOUDFLARE_WAF_PHASES.responseHeadersTransform]: wafRewriteRuleSchema,
  [CLOUDFLARE_WAF_PHASES.custom]: wafBlockRuleSchema,
  [CLOUDFLARE_WAF_PHASES.cacheSettings]: cacheRuleSchema,
} satisfies Record<CloudflareWafPhase, z.ZodObject>;

const cloudflareWafRuleStateSchema = ruleFields.pick({ id: true, ref: true }).partial().loose();
const wafRulesetSchema = z.looseObject({
  id: z.string().min(1),
  rules: z.array(cloudflareWafRuleStateSchema),
});

export type CloudflareRulesResponse = z.output<typeof cloudflareRulesResponseSchema>;
export type CloudflareWafRuleState = z.output<typeof cloudflareWafRuleStateSchema>;
export type CloudflareWafRuleset = z.output<typeof wafRulesetSchema>;
export type CloudflareWafManagedRule = z.output<typeof ruleFields> & {
  action: z.output<(typeof rulesByPhase)[CloudflareWafPhase]>['action'];
  action_parameters?: z.output<typeof wafRewriteRuleSchema>['action_parameters']
    | Pick<z.output<typeof wafRedirectRuleSchema>['action_parameters'], 'from_value'>
    | Pick<z.output<typeof cacheRuleSchema>['action_parameters'], 'cache' | 'edge_ttl' | 'browser_ttl'>;
  ratelimit?: z.output<typeof cloudflareRateLimitSchema>;
};

export type CloudflareWafDesiredRule = CloudflareWafManagedRule & {
  phase: CloudflareWafPhase;
};

export type CloudflareWafRulePlan = Readonly<{
  add: readonly CloudflareWafDesiredRule[];
  reuse: readonly CloudflareWafManagedRule[];
  update: readonly Readonly<{
    id: string;
    current: CloudflareWafManagedRule;
    desired: CloudflareWafDesiredRule;
  }>[];
}>;

export type CloudflareWafRuleToolkit = Readonly<{
  cloudflareWafRuleFingerprint(rule: CloudflareWafManagedRule): string;
  cloudflareWafPreservationFingerprint(
    rules: readonly CloudflareWafRuleState[],
  ): string;
  decodeManagedCloudflareWafRule(
    phase: CloudflareWafPhase,
    state: CloudflareWafRuleState,
    ref: string,
  ): CloudflareWafManagedRule;
  planCloudflareWafRules(
    phase: CloudflareWafPhase,
    currentRules: readonly CloudflareWafRuleState[],
    desiredRules?: readonly CloudflareWafDesiredRule[],
  ): CloudflareWafRulePlan;
}>;

export function wireStringSet(values: readonly string[]): string {
  return `{${values.map((value) => JSON.stringify(value)).join(' ')}}`;
}

export function cloudflareWafRuleInput(
  rule: CloudflareWafManagedRule,
): Omit<CloudflareWafManagedRule, 'id'> {
  const parameters = rule.action_parameters;
  const actionParameters = parameters && 'headers' in parameters
    ? { headers: Object.fromEntries(Object.keys(parameters.headers).sort().map((name) => [name, parameters.headers[name]!])) }
    : parameters;
  return {
    ref: rule.ref,
    description: rule.description,
    expression: rule.expression,
    action: rule.action,
    enabled: rule.enabled,
    ...(actionParameters
      ? { action_parameters: actionParameters }
      : {}),
    ...(rule.ratelimit
      ? {
          ratelimit: {
            characteristics: [...rule.ratelimit.characteristics].sort(),
            period: rule.ratelimit.period,
            requests_per_period: rule.ratelimit.requests_per_period,
            mitigation_timeout: rule.ratelimit.mitigation_timeout,
          },
        }
      : {}),
  };
}

export function createCloudflareWafPlanner(
  rules: readonly CloudflareWafDesiredRule[],
  emergencyRefs: ReadonlySet<string>,
  managedRefs: ReadonlySet<string> = new Set(rules.map(({ ref }) => ref)),
): CloudflareWafRuleToolkit {
  function cloudflareWafRuleFingerprint(
    rule: CloudflareWafManagedRule,
  ): string {
    return rawFirewallFingerprint(cloudflareWafRuleInput(rule));
  }

  function cloudflareWafPreservationFingerprint(
    rules: readonly CloudflareWafRuleState[],
  ): string {
    return rawFirewallFingerprint(
      rules.filter(({ ref }) => !(ref && managedRefs.has(ref))),
    );
  }

  function decodeManagedCloudflareWafRule(
    phase: CloudflareWafPhase,
    state: CloudflareWafRuleState,
    ref: string,
  ): CloudflareWafManagedRule {
    const decoded = rulesByPhase[phase].safeParse(state);
    if (decoded.success) return decoded.data;
    throw new Error(`Invalid managed ${cloudflareRulesService(phase)} rule: ${ref}`, {
      cause: decoded.error,
    });
  }

  function planCloudflareWafRules(
    phase: CloudflareWafPhase,
    currentRules: readonly CloudflareWafRuleState[],
    desiredRules: readonly CloudflareWafDesiredRule[] = rules,
  ): CloudflareWafRulePlan {
    const service = cloudflareRulesService(phase);
    const phaseDesired = desiredRules.filter((rule) => rule.phase === phase);
    const phaseRefs = new Set(phaseDesired.map((rule) => rule.ref));
    for (const current of currentRules) {
      if (
        current.ref
        && managedRefs.has(current.ref)
        && !phaseRefs.has(current.ref)
      ) {
        throw new Error(
          `${service} rule belongs to another phase: ${current.ref}`,
        );
      }
    }
    const add: CloudflareWafDesiredRule[] = [];
    const reuse: CloudflareWafManagedRule[] = [];
    const update: Array<CloudflareWafRulePlan['update'][number]> = [];
    for (const baseline of phaseDesired) {
      const matches = currentRules.filter(({ ref }) => ref === baseline.ref);
      if (matches.length > 1) throw new Error(`Duplicate ${service} rule ref: ${baseline.ref}`);
      const state = matches[0];
      if (!state) {
        add.push(baseline);
        continue;
      }
      const current = decodeManagedCloudflareWafRule(phase, state, baseline.ref);
      const desired = emergencyRefs.has(baseline.ref)
        ? { ...baseline, enabled: current.enabled }
        : baseline;
      if (cloudflareWafRuleFingerprint(current) === cloudflareWafRuleFingerprint(desired)) {
        reuse.push(current);
        continue;
      }
      if (!current.id) throw new Error(`${service} rule cannot be updated without an ID: ${baseline.ref}`);
      update.push({ id: current.id, current, desired });
    }
    return Object.freeze({ add, reuse, update });
  }

  return Object.freeze({
    cloudflareWafRuleFingerprint,
    cloudflareWafPreservationFingerprint,
    decodeManagedCloudflareWafRule,
    planCloudflareWafRules,
  });
}

/** The ruleset of an accepted answer; an answer of another shape throws the rejected fields as its cause. */
export function readCloudflareRuleset({ result }: CloudflareRulesResponse, service: string): CloudflareWafRuleset {
  const decoded = wafRulesetSchema.safeParse(result);
  if (decoded.success) return decoded.data;
  throw new Error(`${service} returned an unrecognized ruleset`, { cause: decoded.error });
}

/** Cloudflare's own error codes and messages, ready to follow a refusal's text. */
export function cloudflareRulesErrorDetails({ errors }: CloudflareRulesResponse): string {
  const details = errors
    .map(({ code, message }) => [code, message].filter(Boolean).join(': '))
    .filter(Boolean)
    .join('; ');
  return details && `: ${details}`;
}
