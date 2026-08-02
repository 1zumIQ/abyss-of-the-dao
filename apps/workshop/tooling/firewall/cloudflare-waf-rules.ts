import { z } from 'zod';

import {
  WORKSHOP_ARTIFACT_FIREWALL_PATH,
  WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME,
  WORKSHOP_ARTIFACT_FIREWALL_RULES,
  rawFirewallFingerprint,
  type FirewallCondition,
  type FirewallRule,
} from './artifact-firewall-config';

export const CLOUDFLARE_WAF_HOSTS = Object.freeze({
  preview: 'preview.cf.daoyuan.mayuworld.com',
  production: 'cf.daoyuan.mayuworld.com',
} as const);

export const CLOUDFLARE_WAF_PHASES = Object.freeze({
  custom: 'http_request_firewall_custom',
  ratelimit: 'http_ratelimit',
} as const);

export type CloudflareWafPhase =
  (typeof CLOUDFLARE_WAF_PHASES)[keyof typeof CLOUDFLARE_WAF_PHASES];

// Rate limiting counts per IP only until the zone has a JA4 (Bot Management)
// entitlement; add 'cf.bot_management.ja4' to restore the Vercel [ip, ja4]
// key set (ADR 2026-07-30). The in-app subject limiter stays authoritative.
export const CLOUDFLARE_RATE_LIMIT_CHARACTERISTICS: readonly string[] =
  Object.freeze(['cf.colo.id', 'ip.src']);

export const CLOUDFLARE_WAF_RULE_REFS = Object.freeze({
  methodDeny: 'daoyuan_workshop_artifact_method_deny',
  readRateLimit: 'daoyuan_workshop_artifact_read_rate_limit',
  previewEmergency: 'daoyuan_workshop_artifact_preview_emergency_stop',
  productionEmergency: 'daoyuan_workshop_artifact_production_emergency_stop',
} as const);

export const CLOUDFLARE_WAF_EMERGENCY_RULE_REF = Object.freeze({
  preview: CLOUDFLARE_WAF_RULE_REFS.previewEmergency,
  production: CLOUDFLARE_WAF_RULE_REFS.productionEmergency,
} as const);

const RULE_REF_BY_NAME: ReadonlyMap<string, string> = new Map([
  [
    'Workshop artifact unsupported method deny',
    CLOUDFLARE_WAF_RULE_REFS.methodDeny,
  ],
  [
    'Workshop artifact GET HEAD rate limit',
    CLOUDFLARE_WAF_RULE_REFS.readRateLimit,
  ],
  [
    WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME.preview,
    CLOUDFLARE_WAF_RULE_REFS.previewEmergency,
  ],
  [
    WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME.production,
    CLOUDFLARE_WAF_RULE_REFS.productionEmergency,
  ],
]);

export const CLOUDFLARE_WAF_MANAGED_REFS: ReadonlySet<string> = new Set(
  Object.values(CLOUDFLARE_WAF_RULE_REFS),
);

const CLOUDFLARE_WAF_EMERGENCY_REFS: ReadonlySet<string> = new Set(
  Object.values(CLOUDFLARE_WAF_EMERGENCY_RULE_REF),
);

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
  action: 'block';
  enabled: boolean;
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

function cloudflareHost(environment: string): string {
  if (environment === 'preview' || environment === 'production') {
    return CLOUDFLARE_WAF_HOSTS[environment];
  }
  throw new Error(`Unsupported Firewall environment value: ${environment}`);
}

function wireString(value: string): string {
  return JSON.stringify(value);
}

function wireStringSet(values: readonly string[]): string {
  return `{${values.map(wireString).join(' ')}}`;
}

const CLOUDFLARE_ARTIFACT_PATH_PATTERNS = Object.freeze([
  '/workshop/api/registry/packages/*/releases/*/artifact',
  '/workshop/api/registry/packages/*/releases/*/artifact/',
]);

function cloudflarePathCondition(value: string): string {
  if (value !== WORKSHOP_ARTIFACT_FIREWALL_PATH) {
    throw new Error(`Unsupported Firewall path expression for Cloudflare: ${value}`);
  }
  return `(${CLOUDFLARE_ARTIFACT_PATH_PATTERNS.map((pattern) => (
    `http.request.uri.path strict wildcard ${wireString(pattern)}`
  )).join(' or ')})`;
}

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
    return cloudflarePathCondition(value);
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
  throw new Error(
    `Unsupported Firewall condition for Cloudflare: ${condition.type} ${condition.op}`,
  );
}

export function cloudflareWafExpression(rule: FirewallRule): string {
  return rule.conditionGroup
    .map(({ conditions }) => (
      `(${conditions.map(cloudflareCondition).join(' and ')})`
    ))
    .join(' or ');
}

function translateManagedRule(rule: FirewallRule): CloudflareWafDesiredRule {
  const ref = RULE_REF_BY_NAME.get(rule.name);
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

export function createCloudflareWafRules(): readonly CloudflareWafDesiredRule[] {
  return Object.freeze(WORKSHOP_ARTIFACT_FIREWALL_RULES.map(translateManagedRule));
}

export function desiredCloudflareWafEmergencyRule(
  environment: keyof typeof CLOUDFLARE_WAF_EMERGENCY_RULE_REF,
  active: boolean,
): CloudflareWafDesiredRule {
  const ref = CLOUDFLARE_WAF_EMERGENCY_RULE_REF[environment];
  const baseline = createCloudflareWafRules().find((rule) => rule.ref === ref);
  if (!baseline) {
    throw new TypeError('Cloudflare emergency WAF baseline is missing');
  }
  return { ...baseline, enabled: active };
}

export function cloudflareWafRuleInput(
  rule: CloudflareWafManagedRule,
): Omit<CloudflareWafManagedRule, 'id'> {
  return {
    ref: rule.ref,
    description: rule.description,
    expression: rule.expression,
    action: 'block',
    enabled: rule.enabled,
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

export function cloudflareWafRuleFingerprint(
  rule: CloudflareWafManagedRule,
): string {
  return rawFirewallFingerprint(cloudflareWafRuleInput(rule));
}

export function cloudflareWafPreservationFingerprint(
  rules: readonly CloudflareWafRuleState[],
): string {
  return rawFirewallFingerprint(
    rules.filter(({ ref }) => !(ref && CLOUDFLARE_WAF_MANAGED_REFS.has(ref))),
  );
}

export function decodeManagedCloudflareWafRule(
  phase: CloudflareWafPhase,
  state: CloudflareWafRuleState,
  ref: string,
): CloudflareWafManagedRule {
  const schema = phase === CLOUDFLARE_WAF_PHASES.ratelimit
    ? wafRateLimitRuleSchema
    : wafBlockRuleSchema;
  const decoded = schema.safeParse(state);
  if (decoded.success) return decoded.data as CloudflareWafManagedRule;
  throw new Error(`Invalid managed Cloudflare WAF rule: ${ref}`, {
    cause: decoded.error,
  });
}

export function planCloudflareWafRules(
  phase: CloudflareWafPhase,
  currentRules: readonly CloudflareWafRuleState[],
  desiredRules: readonly CloudflareWafDesiredRule[] = createCloudflareWafRules(),
): CloudflareWafRulePlan {
  const phaseDesired = desiredRules.filter((rule) => rule.phase === phase);
  const phaseRefs = new Set(phaseDesired.map((rule) => rule.ref));
  for (const current of currentRules) {
    if (
      current.ref
      && CLOUDFLARE_WAF_MANAGED_REFS.has(current.ref)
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
    const desired = CLOUDFLARE_WAF_EMERGENCY_REFS.has(baseline.ref)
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
