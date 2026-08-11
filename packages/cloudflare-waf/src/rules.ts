import { z } from 'zod';

import {
  rawFirewallFingerprint,
  type FirewallCondition,
  type FirewallRule,
} from '@daoyuan/cloudflare-waf/fingerprint';

export const CLOUDFLARE_WAF_HOSTS = Object.freeze({
  preview: 'preview.daoyuan.mayuworld.com',
  production: 'daoyuan.mayuworld.com',
} as const);

export const CLOUDFLARE_WAF_PHASES = Object.freeze({
  custom: 'http_request_firewall_custom',
  ratelimit: 'http_ratelimit',
  // Redirect rules (Single Redirects) live in their own phase; the redirect
  // action is rejected by the API in http_request_firewall_custom (error
  // 20016), and http_request_redirect does not exist at zone level. The
  // documented zone-level redirect phase is http_request_dynamic_redirect.
  redirect: 'http_request_dynamic_redirect',
} as const);

export type CloudflareWafPhase =
  (typeof CLOUDFLARE_WAF_PHASES)[keyof typeof CLOUDFLARE_WAF_PHASES];

// Rate limiting counts per IP only until the zone has a JA4 (Bot Management)
// entitlement; add 'cf.bot_management.ja4' to restore the Vercel [ip, ja4]
// key set. The in-app subject limiter stays authoritative.
export const CLOUDFLARE_RATE_LIMIT_CHARACTERISTICS: readonly string[] =
  Object.freeze(['cf.colo.id', 'ip.src']);

const cloudflareErrorSchema = z.object({
  code: z.union([z.number(), z.string()]).optional(),
  message: z.string().optional(),
}).loose();

const cloudflareResponseSchema = z.object({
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

const wafBlockRuleSchema = z.object({
  id: z.string().min(1).optional(),
  ref: z.string().min(1),
  description: z.string(),
  expression: z.string().min(1),
  action: z.literal('block'),
  enabled: z.boolean(),
}).loose();

const wafRedirectRuleSchema = z.object({
  id: z.string().min(1).optional(),
  ref: z.string().min(1),
  description: z.string(),
  expression: z.string().min(1),
  action: z.literal('redirect'),
  enabled: z.boolean(),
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

const wafRateLimitRuleSchema = z.object({
  id: z.string().min(1).optional(),
  ref: z.string().min(1),
  description: z.string(),
  expression: z.string().min(1),
  action: z.literal('block'),
  enabled: z.boolean(),
  ratelimit: cloudflareRateLimitSchema,
}).loose();

const cloudflareWafRuleStateSchema = z.object({
  id: z.string().min(1).optional(),
  ref: z.string().min(1).optional(),
}).loose();

const wafRulesetSchema = z.object({
  id: z.string().min(1),
  rules: z.array(cloudflareWafRuleStateSchema),
}).loose();

const wafRulesetResponseSchema = z.object({
  success: z.boolean(),
  errors: z.array(cloudflareErrorSchema).default([]),
  result: wafRulesetSchema,
}).loose();

export type CloudflareWafResponse = z.infer<typeof cloudflareResponseSchema>;
export type CloudflareWafRuleState = z.infer<typeof cloudflareWafRuleStateSchema>;
export type CloudflareWafRuleset = z.infer<typeof wafRulesetSchema>;

export type CloudflareWafManagedRule = {
  id?: string;
  ref: string;
  description: string;
  expression: string;
  action: 'block' | 'redirect';
  enabled: boolean;
  action_parameters?: {
    from_value: {
      status_code: number;
      target_url: {
        value: string;
      };
      preserve_query_string?: boolean;
    };
  };
  ratelimit?: {
    characteristics: string[];
    period: number;
    requests_per_period: number;
    mitigation_timeout: number;
  };
};

export type CloudflareWafDesiredRule = CloudflareWafManagedRule & {
  phase: CloudflareWafPhase;
};

export type CloudflareWafRuleUpdate = Readonly<{
  id: string;
  current: CloudflareWafManagedRule;
  desired: CloudflareWafDesiredRule;
}>;

export type CloudflareWafRulePlan = Readonly<{
  add: readonly CloudflareWafDesiredRule[];
  reuse: readonly CloudflareWafManagedRule[];
  update: readonly CloudflareWafRuleUpdate[];
}>;

/**
 * Per-app data that the shared planning core is parameterized by:
 * rule-name to Cloudflare ref mapping, the refs the app structurally manages,
 * the refs that may be toggled by an emergency stop, and the app's path
 * condition strategy. `translatePathCondition` returns the Cloudflare path
 * expression for a Vercel path regex, or `null` when the app does not own it.
 */
export type CloudflareWafRuleContext = Readonly<{
  ruleRefByName: ReadonlyMap<string, string>;
  managedRefs: ReadonlySet<string>;
  emergencyRefs: ReadonlySet<string>;
  translatePathCondition: (value: string) => string | null;
  desiredRules: readonly FirewallRule[];
}>;

export type CloudflareWafRuleToolkit = Readonly<{
  cloudflareWafExpression(rule: FirewallRule): string;
  translateManagedRule(rule: FirewallRule): CloudflareWafDesiredRule;
  createCloudflareWafRules(
    rules: readonly FirewallRule[],
  ): readonly CloudflareWafDesiredRule[];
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

function cloudflareHost(environment: string): string {
  if (environment === 'preview' || environment === 'production') {
    return CLOUDFLARE_WAF_HOSTS[environment];
  }
  throw new Error(`Unsupported Firewall environment value: ${environment}`);
}

export function wireString(value: string): string {
  return JSON.stringify(value);
}

export function wireStringSet(values: readonly string[]): string {
  return `{${values.map(wireString).join(' ')}}`;
}

export function cloudflareWafRuleInput(
  rule: CloudflareWafManagedRule,
): Omit<CloudflareWafManagedRule, 'id'> {
  return {
    ref: rule.ref,
    description: rule.description,
    expression: rule.expression,
    action: rule.action,
    enabled: rule.enabled,
    ...(rule.action_parameters
      ? { action_parameters: rule.action_parameters }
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

export function createCloudflareWafRuleToolkit(
  context: CloudflareWafRuleContext,
): CloudflareWafRuleToolkit {
  const {
    ruleRefByName,
    managedRefs,
    emergencyRefs,
    translatePathCondition,
    desiredRules: contextDesiredRules,
  } = context;

  function cloudflareCondition(condition: FirewallCondition): string {
    const value = condition.value;
    if (condition.type === 'environment') {
      if (condition.op === 'eq' && typeof value === 'string') {
        return `http.host eq ${wireString(cloudflareHost(value))}`;
      }
      if (condition.op === 'inc' && Array.isArray(value)) {
        const hosts = value.map(cloudflareHost).sort();
        return `http.host in ${wireStringSet(hosts)}`;
      }
    }
    if (
      condition.type === 'path'
      && condition.op === 're'
      && typeof value === 'string'
    ) {
      const translated = translatePathCondition(value);
      if (translated !== null) return translated;
    }
    if (condition.type === 'method') {
      if (condition.op === 'eq' && typeof value === 'string') {
        return `http.request.method eq ${wireString(value)}`;
      }
      if (
        Array.isArray(value)
        && (condition.op === 'inc' || condition.op === 'ninc')
      ) {
        const set = `http.request.method in ${wireStringSet([...value].sort())}`;
        return condition.op === 'inc' ? set : `(not ${set})`;
      }
    }
    if (condition.type === 'country') {
      if (
        (condition.op === 'eq' || condition.op === 'ne')
        && typeof value === 'string'
      ) {
        return `ip.geoip.country ${condition.op} ${wireString(value)}`;
      }
      if (
        Array.isArray(value)
        && (condition.op === 'inc' || condition.op === 'ninc')
      ) {
        const set = `ip.geoip.country in ${wireStringSet([...value].sort())}`;
        return condition.op === 'inc' ? set : `(not ${set})`;
      }
    }
    throw new Error(
      `Unsupported Firewall condition for Cloudflare: ${condition.type} ${condition.op}`,
    );
  }

  function cloudflareWafExpression(rule: FirewallRule): string {
    return rule.conditionGroup
      .map(({ conditions }) => (
        `(${conditions.map(cloudflareCondition).join(' and ')})`
      ))
      .join(' or ');
  }

  function translateManagedRule(rule: FirewallRule): CloudflareWafDesiredRule {
    const ref = ruleRefByName.get(rule.name);
    if (!ref) {
      throw new Error(
        `Missing Cloudflare WAF ref for managed rule: ${rule.name}`,
      );
    }
    const base = {
      ref,
      description: rule.description ?? rule.name,
      expression: cloudflareWafExpression(rule),
      action: 'block' as const,
      enabled: rule.active,
    };
    const mitigate = rule.action.mitigate;
    const rateLimit = mitigate.rateLimit;
    if (mitigate.action === 'deny' && rateLimit == null) {
      return { ...base, phase: CLOUDFLARE_WAF_PHASES.custom };
    }
    if (mitigate.action === 'redirect') {
      const redirect = mitigate.redirect as
        | { location?: unknown; permanent?: unknown; preserveQueryString?: unknown }
        | null
        | undefined;
      if (typeof redirect?.location !== 'string' || redirect.location.length === 0) {
        throw new Error(`Unsupported Firewall action for Cloudflare: ${rule.name}`);
      }
      return {
        ...base,
        phase: CLOUDFLARE_WAF_PHASES.redirect,
        action: 'redirect',
        action_parameters: {
          from_value: {
            status_code: redirect.permanent === true ? 301 : 302,
            target_url: { value: redirect.location },
            preserve_query_string: redirect.preserveQueryString === true,
          },
        },
      };
    }
    if (
      mitigate.action === 'rate_limit'
      && rateLimit
      && rateLimit.algo === 'fixed_window'
      && rateLimit.action === 'deny'
    ) {
      return {
        ...base,
        phase: CLOUDFLARE_WAF_PHASES.ratelimit,
        ratelimit: {
          characteristics: [...CLOUDFLARE_RATE_LIMIT_CHARACTERISTICS],
          period: rateLimit.window,
          requests_per_period: rateLimit.limit,
          // Cloudflare requires mitigation_timeout >= period; the deny window
          // stays identical to the fixed measurement window.
          mitigation_timeout: rateLimit.window,
        },
      };
    }
    throw new Error(`Unsupported Firewall action for Cloudflare: ${rule.name}`);
  }

  function createCloudflareWafRules(
    rules: readonly FirewallRule[],
  ): readonly CloudflareWafDesiredRule[] {
    return Object.freeze(rules.map(translateManagedRule));
  }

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
    const schema = phase === CLOUDFLARE_WAF_PHASES.ratelimit
      ? wafRateLimitRuleSchema
      : phase === CLOUDFLARE_WAF_PHASES.redirect
        ? wafRedirectRuleSchema
        : wafBlockRuleSchema;
    const decoded = schema.safeParse(state);
    if (decoded.success) return decoded.data as CloudflareWafManagedRule;
    throw new Error(`Invalid managed Cloudflare WAF rule: ${ref}`, {
      cause: decoded.error,
    });
  }

  function planCloudflareWafRules(
    phase: CloudflareWafPhase,
    currentRules: readonly CloudflareWafRuleState[],
    desiredRules: readonly CloudflareWafDesiredRule[] = createCloudflareWafRules(
      contextDesiredRules,
    ),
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
    const add: CloudflareWafDesiredRule[] = [];
    const reuse: CloudflareWafManagedRule[] = [];
    const update: CloudflareWafRuleUpdate[] = [];
    for (const baseline of phaseDesired) {
      const matches = currentRules.filter(({ ref }) => ref === baseline.ref);
      if (matches.length > 1) {
        throw new Error(`Duplicate Cloudflare WAF rule ref: ${baseline.ref}`);
      }
      const state = matches[0];
      if (!state) {
        add.push(baseline);
        continue;
      }
      const current = decodeManagedCloudflareWafRule(phase, state, baseline.ref);
      // Emergency stops keep their current enabled state during structural
      // synchronization, mirroring the Vercel flow.
      const desired = emergencyRefs.has(baseline.ref)
        ? { ...baseline, enabled: current.enabled }
        : baseline;
      if (
        cloudflareWafRuleFingerprint(current)
        === cloudflareWafRuleFingerprint(desired)
      ) {
        reuse.push(current);
        continue;
      }
      if (!current.id) {
        throw new Error(
          `Cloudflare WAF rule cannot be updated without an ID: ${baseline.ref}`,
        );
      }
      update.push({ id: current.id, current, desired });
    }
    return Object.freeze({ add, reuse, update });
  }

  return Object.freeze({
    cloudflareWafExpression,
    translateManagedRule,
    createCloudflareWafRules,
    cloudflareWafRuleFingerprint,
    cloudflareWafPreservationFingerprint,
    decodeManagedCloudflareWafRule,
    planCloudflareWafRules,
  });
}

export function decodeCloudflareWafResponse(
  input: unknown,
): CloudflareWafResponse {
  return cloudflareResponseSchema.parse(input);
}

export function decodeCloudflareWafRulesetResponse(
  input: unknown,
): CloudflareWafRuleset {
  const response = wafRulesetResponseSchema.parse(input);
  assertCloudflareWafSucceeded(response);
  return response.result;
}

export function assertCloudflareWafResponse(input: unknown): void {
  assertCloudflareWafSucceeded(decodeCloudflareWafResponse(input));
}

function assertCloudflareWafSucceeded({
  success,
  errors,
}: CloudflareWafResponse): void {
  if (success) return;
  const details = errors
    .map(({ code, message }) => [code, message].filter(Boolean).join(': '))
    .filter(Boolean)
    .join('; ');
  throw new Error(
    `Cloudflare WAF request failed${details ? `: ${details}` : ''}`,
  );
}
