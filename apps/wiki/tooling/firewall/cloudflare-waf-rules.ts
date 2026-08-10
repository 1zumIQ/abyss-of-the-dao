import {
  CLOUDFLARE_WAF_PHASES,
  createCloudflareWafRuleToolkit,
  type CloudflareWafDesiredRule,
  type CloudflareWafManagedRule,
  type CloudflareWafPhase,
  type CloudflareWafRulePlan,
  type CloudflareWafRuleState,
  type CloudflareWafRuleset,
} from '@daoyuan/cloudflare-waf/rules';
import {
  WIKI_SITE_FIREWALL_RULES,
  WIKI_SITE_GEO_REDIRECT_RULE_NAME,
} from './site-firewall-config';

export { CLOUDFLARE_WAF_PHASES };
export type {
  CloudflareWafDesiredRule,
  CloudflareWafManagedRule,
  CloudflareWafPhase,
  CloudflareWafRulePlan,
  CloudflareWafRuleState,
  CloudflareWafRuleset,
};

export const CLOUDFLARE_WAF_RULE_REFS = Object.freeze({
  geoRedirect: 'daoyuan_wiki_site_geo_redirect',
} as const);

const RULE_REF_BY_NAME: ReadonlyMap<string, string> = new Map([
  [
    WIKI_SITE_GEO_REDIRECT_RULE_NAME,
    CLOUDFLARE_WAF_RULE_REFS.geoRedirect,
  ],
]);

export const CLOUDFLARE_WAF_MANAGED_REFS: ReadonlySet<string> = new Set(
  Object.values(CLOUDFLARE_WAF_RULE_REFS),
);

// The site firewall has no emergency-stop rules; emergency refs stay empty so
// structural sync never freezes enabled state.
const CLOUDFLARE_WAF_EMERGENCY_REFS: ReadonlySet<string> = new Set();

const toolkit = createCloudflareWafRuleToolkit({
  ruleRefByName: RULE_REF_BY_NAME,
  managedRefs: CLOUDFLARE_WAF_MANAGED_REFS,
  emergencyRefs: CLOUDFLARE_WAF_EMERGENCY_REFS,
  translatePathCondition: () => null,
  desiredRules: WIKI_SITE_FIREWALL_RULES,
});

export const cloudflareWafExpression = toolkit.cloudflareWafExpression;

export function createCloudflareWafRules(): readonly CloudflareWafDesiredRule[] {
  return toolkit.createCloudflareWafRules(WIKI_SITE_FIREWALL_RULES);
}

export const cloudflareWafRuleFingerprint =
  toolkit.cloudflareWafRuleFingerprint;
export const cloudflareWafPreservationFingerprint =
  toolkit.cloudflareWafPreservationFingerprint;
export const decodeManagedCloudflareWafRule =
  toolkit.decodeManagedCloudflareWafRule;

export function planCloudflareWafRules(
  phase: CloudflareWafPhase,
  currentRules: readonly CloudflareWafRuleState[],
  desiredRules?: readonly CloudflareWafDesiredRule[],
): CloudflareWafRulePlan {
  return toolkit.planCloudflareWafRules(
    phase,
    currentRules,
    desiredRules ?? createCloudflareWafRules(),
  );
}
