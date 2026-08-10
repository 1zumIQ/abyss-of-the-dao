import {
  createCloudflareWafRuleToolkit,
  wireString,
  type CloudflareWafDesiredRule,
  type CloudflareWafPhase,
  type CloudflareWafRulePlan,
  type CloudflareWafRuleState,
} from '@daoyuan/cloudflare-waf/rules';
import {
  WORKSHOP_ARTIFACT_FIREWALL_PATH,
  WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME,
  WORKSHOP_ARTIFACT_FIREWALL_RULES,
} from './artifact-firewall-config';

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

const CLOUDFLARE_ARTIFACT_PATH_PATTERNS = Object.freeze([
  '/workshop/api/registry/packages/*/releases/*/artifact',
  '/workshop/api/registry/packages/*/releases/*/artifact/',
]);

function translatePathCondition(value: string): string | null {
  if (value !== WORKSHOP_ARTIFACT_FIREWALL_PATH) {
    return null;
  }
  return `(${CLOUDFLARE_ARTIFACT_PATH_PATTERNS.map((pattern) => (
    `http.request.uri.path strict wildcard ${wireString(pattern)}`
  )).join(' or ')})`;
}

export const cloudflareWafToolkit = createCloudflareWafRuleToolkit({
  ruleRefByName: RULE_REF_BY_NAME,
  managedRefs: CLOUDFLARE_WAF_MANAGED_REFS,
  emergencyRefs: CLOUDFLARE_WAF_EMERGENCY_REFS,
  translatePathCondition,
  desiredRules: WORKSHOP_ARTIFACT_FIREWALL_RULES,
});

export const cloudflareWafExpression =
  cloudflareWafToolkit.cloudflareWafExpression;

export function createCloudflareWafRules(): readonly CloudflareWafDesiredRule[] {
  return cloudflareWafToolkit.createCloudflareWafRules(WORKSHOP_ARTIFACT_FIREWALL_RULES);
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

export const cloudflareWafRuleFingerprint =
  cloudflareWafToolkit.cloudflareWafRuleFingerprint;
export const cloudflareWafPreservationFingerprint =
  cloudflareWafToolkit.cloudflareWafPreservationFingerprint;
export const decodeManagedCloudflareWafRule =
  cloudflareWafToolkit.decodeManagedCloudflareWafRule;

export function planCloudflareWafRules(
  phase: CloudflareWafPhase,
  currentRules: readonly CloudflareWafRuleState[],
  desiredRules?: readonly CloudflareWafDesiredRule[],
): CloudflareWafRulePlan {
  return cloudflareWafToolkit.planCloudflareWafRules(
    phase,
    currentRules,
    desiredRules ?? createCloudflareWafRules(),
  );
}
