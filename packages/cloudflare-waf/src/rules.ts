import { z } from 'zod';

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
} as const);

export type CloudflareWafPhase =
  (typeof CLOUDFLARE_WAF_PHASES)[keyof typeof CLOUDFLARE_WAF_PHASES];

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

const rulesByPhase = {
  [CLOUDFLARE_WAF_PHASES.ratelimit]: wafRateLimitRuleSchema,
  [CLOUDFLARE_WAF_PHASES.redirect]: wafRedirectRuleSchema,
  [CLOUDFLARE_WAF_PHASES.responseHeadersTransform]: wafRewriteRuleSchema,
  [CLOUDFLARE_WAF_PHASES.custom]: wafBlockRuleSchema,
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
    | Pick<z.output<typeof wafRedirectRuleSchema>['action_parameters'], 'from_value'>;
  ratelimit?: z.output<typeof cloudflareRateLimitSchema>;
};

export type CloudflareWafDesiredRule = CloudflareWafManagedRule & {
  phase: CloudflareWafPhase;
};

type RulePlan<Current, Desired> = Readonly<{
  add: readonly Desired[];
  reuse: readonly Current[];
  update: readonly Readonly<{ id: string; current: Current; desired: Desired }>[];
}>;

export type CloudflareWafRulePlan = RulePlan<CloudflareWafManagedRule, CloudflareWafDesiredRule>;

/** Match only owned references. The caller's schema and fingerprint define the fields it manages. */
export function planCloudflareRules<
  Current extends { ref: string; id?: string; enabled: boolean },
  Desired extends Current,
>(
  currentRules: readonly CloudflareWafRuleState[],
  desiredRules: readonly Desired[],
  options: {
    label: string;
    decode: (rule: CloudflareWafRuleState, ref: string) => Current;
    fingerprint: (rule: Current) => string;
    preserveEnabled?: ReadonlySet<string>;
  },
): RulePlan<Current, Desired> {
  const add: Desired[] = [];
  const reuse: Current[] = [];
  const update: Array<{ id: string; current: Current; desired: Desired }> = [];
  for (const baseline of desiredRules) {
    const matches = currentRules.filter(({ ref }) => ref === baseline.ref);
    if (matches.length > 1) throw new Error(`Duplicate ${options.label} ref: ${baseline.ref}`);
    const state = matches[0];
    if (!state) {
      add.push(baseline);
      continue;
    }
    const current = options.decode(state, baseline.ref);
    const desired = options.preserveEnabled?.has(baseline.ref)
      ? { ...baseline, enabled: current.enabled }
      : baseline;
    if (options.fingerprint(current) === options.fingerprint(desired)) {
      reuse.push(current);
      continue;
    }
    if (!current.id) throw new Error(`${options.label} cannot be updated without an ID: ${baseline.ref}`);
    update.push({ id: current.id, current, desired });
  }
  return Object.freeze({ add, reuse, update });
}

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
    throw new Error(`Invalid managed Cloudflare WAF rule: ${ref}`, {
      cause: decoded.error,
    });
  }

  function planCloudflareWafRules(
    phase: CloudflareWafPhase,
    currentRules: readonly CloudflareWafRuleState[],
    desiredRules: readonly CloudflareWafDesiredRule[] = rules,
  ): CloudflareWafRulePlan {
    const phaseDesired = desiredRules.filter((rule) => rule.phase === phase);
    const phaseRefs = new Set(phaseDesired.map((rule) => rule.ref));
    for (const current of currentRules) {
      if (
        current.ref
        && managedRefs.has(current.ref)
        && !phaseRefs.has(current.ref)
      ) {
        throw new Error(
          `Cloudflare WAF rule belongs to another phase: ${current.ref}`,
        );
      }
    }
    return planCloudflareRules(currentRules, phaseDesired, {
      label: 'Cloudflare WAF rule',
      decode: (state, ref) => decodeManagedCloudflareWafRule(phase, state, ref),
      fingerprint: cloudflareWafRuleFingerprint,
      preserveEnabled: emergencyRefs,
    });
  }

  return Object.freeze({
    cloudflareWafRuleFingerprint,
    cloudflareWafPreservationFingerprint,
    decodeManagedCloudflareWafRule,
    planCloudflareWafRules,
  });
}

export function readCloudflareRuleset(response: CloudflareRulesResponse, service: string): CloudflareWafRuleset {
  assertCloudflareRulesSucceeded(response, service);
  return wafRulesetSchema.parse(response.result);
}

export function assertCloudflareRulesSucceeded(
  { success, errors }: CloudflareRulesResponse,
  service: string,
): void {
  if (success) return;
  const details = errors
    .map(({ code, message }) => [code, message].filter(Boolean).join(': '))
    .filter(Boolean)
    .join('; ');
  throw new Error(
    `${service} request failed${details ? `: ${details}` : ''}`,
  );
}
