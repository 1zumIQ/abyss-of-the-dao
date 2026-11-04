import {
  CLOUDFLARE_WAF_PHASES,
  createCloudflareWafRuleToolkit,
  wireStringSet,
  type CloudflareWafDesiredRule,
  type CloudflareWafPhase,
  type CloudflareWafRulePlan,
  type CloudflareWafRuleState,
} from '@daoyuan/cloudflare-waf/rules';
import type { CloudflareWafSyncOptions } from '@daoyuan/cloudflare-waf/sync';
import {
  APPLAUSE_FIREWALL_RULES,
} from './applause-firewall-config';

export const CLOUDFLARE_WAF_RULE_REFS = Object.freeze({
  methodDeny: 'daoyuan_wiki_applause_method_deny',
  readRateLimit: 'daoyuan_wiki_applause_read_rate_limit',
  writeRateLimit: 'daoyuan_wiki_applause_write_rate_limit',
  previewEmergency: 'daoyuan_wiki_applause_preview_emergency_stop',
  productionEmergency: 'daoyuan_wiki_applause_production_emergency_stop',
} as const);

const CLOUDFLARE_WAF_EMERGENCY_RULE_REF = Object.freeze({
  preview: CLOUDFLARE_WAF_RULE_REFS.previewEmergency,
  production: CLOUDFLARE_WAF_RULE_REFS.productionEmergency,
} as const);

const RULE_REF_BY_NAME: ReadonlyMap<string, string> = new Map([
  [
    'Applause API unsupported method deny',
    CLOUDFLARE_WAF_RULE_REFS.methodDeny,
  ],
  [
    'Applause API GET HEAD rate limit',
    CLOUDFLARE_WAF_RULE_REFS.readRateLimit,
  ],
  [
    'Applause API POST rate limit',
    CLOUDFLARE_WAF_RULE_REFS.writeRateLimit,
  ],
  [
    'Applause API Preview emergency stop',
    CLOUDFLARE_WAF_RULE_REFS.previewEmergency,
  ],
  [
    'Applause API Production emergency stop',
    CLOUDFLARE_WAF_RULE_REFS.productionEmergency,
  ],
]);

const CLOUDFLARE_WAF_MANAGED_REFS: ReadonlySet<string> = new Set(
  Object.values(CLOUDFLARE_WAF_RULE_REFS),
);

const CLOUDFLARE_WAF_EMERGENCY_REFS: ReadonlySet<string> = new Set(
  Object.values(CLOUDFLARE_WAF_EMERGENCY_RULE_REF),
);

const WRITE_APPLAUSE_PATHS = Object.freeze([
  '/api/v1/characters/applause',
  '/api/v1/characters/applause/',
]);
const READ_APPLAUSE_PATHS = Object.freeze([
  '/api/v1/characters/applause/quota',
  '/api/v1/characters/applause/quota/',
  '/api/v1/characters/applause/rankings',
  '/api/v1/characters/applause/rankings/',
  '/api/v1/characters/applause/rankings/weekly',
  '/api/v1/characters/applause/rankings/weekly/',
]);
const CLOUDFLARE_PATHS_BY_VERCEL_REGEX: ReadonlyMap<
  string,
  readonly string[]
> = new Map([
  ['^/api/v1/characters/applause/?$', WRITE_APPLAUSE_PATHS],
  [
    '^/api/v1/characters/applause/(?:quota|rankings(?:/weekly)?)/?$',
    READ_APPLAUSE_PATHS,
  ],
  [
    '^/api/v1/characters/applause(?:/(?:quota|rankings(?:/weekly)?))?/?$',
    [...WRITE_APPLAUSE_PATHS, ...READ_APPLAUSE_PATHS],
  ],
]);

function translatePathCondition(value: string): string | null {
  const paths = CLOUDFLARE_PATHS_BY_VERCEL_REGEX.get(value);
  if (!paths) return null;
  return `http.request.uri.path in ${wireStringSet([...paths].sort())}`;
}

const cloudflareWafToolkit = createCloudflareWafRuleToolkit({
  ruleRefByName: RULE_REF_BY_NAME,
  managedRefs: CLOUDFLARE_WAF_MANAGED_REFS,
  emergencyRefs: CLOUDFLARE_WAF_EMERGENCY_REFS,
  translatePathCondition,
  desiredRules: APPLAUSE_FIREWALL_RULES,
});

export const applauseCloudflareWafScope: CloudflareWafSyncOptions = {
  label: 'Applause Cloudflare WAF',
  phases: [
    CLOUDFLARE_WAF_PHASES.custom,
    CLOUDFLARE_WAF_PHASES.ratelimit,
  ],
  toolkit: cloudflareWafToolkit,
};

export function createCloudflareWafRules(): readonly CloudflareWafDesiredRule[] {
  return cloudflareWafToolkit.createCloudflareWafRules(APPLAUSE_FIREWALL_RULES);
}

export const cloudflareWafPreservationFingerprint =
  cloudflareWafToolkit.cloudflareWafPreservationFingerprint;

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
