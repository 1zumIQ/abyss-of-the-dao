import { previewOrigin } from '@daoyuan/cli/target';
import {
  CLOUDFLARE_WAF_PHASES,
  createCloudflareWafPlanner,
  type CloudflareWafDesiredRule,
} from '@daoyuan/cloudflare-waf/rules';

const hosts = {
  preview: new URL(previewOrigin()).hostname,
  production: 'daoyuan.mayuworld.com',
} as const;
const artifactPath = '(http.request.uri.path strict wildcard '
  + '"/workshop/api/registry/packages/*/releases/*/artifact" or '
  + 'http.request.uri.path strict wildcard '
  + '"/workshop/api/registry/packages/*/releases/*/artifact/")';

export const CLOUDFLARE_WAF_EMERGENCY_RULE_REF = {
  preview: 'daoyuan_workshop_artifact_preview_emergency_stop',
  production: 'daoyuan_workshop_artifact_production_emergency_stop',
} as const;

export function desiredCloudflareWafEmergencyRule(
  environment: keyof typeof hosts,
  enabled: boolean,
): CloudflareWafDesiredRule {
  const label = environment === 'preview' ? 'Preview' : 'Production';
  return {
    ref: CLOUDFLARE_WAF_EMERGENCY_RULE_REF[environment],
    phase: CLOUDFLARE_WAF_PHASES.custom,
    description: `Inactive emergency deny for the ${label} artifact route`,
    expression: `(http.host eq "${hosts[environment]}" and ${artifactPath})`,
    action: 'block',
    enabled,
  };
}

const desiredRules = [
  {
    ref: 'daoyuan_workshop_artifact_method_deny',
    phase: CLOUDFLARE_WAF_PHASES.custom,
    description: 'Deny unsupported methods on the canonical artifact route',
    expression: `(http.host in {"${hosts.production}" "${hosts.preview}"} and ${artifactPath} and `
      + '(not http.request.method in {"GET" "HEAD"}))',
    action: 'block',
    enabled: true,
  },
  desiredCloudflareWafEmergencyRule('preview', false),
  desiredCloudflareWafEmergencyRule('production', false),
] satisfies readonly CloudflareWafDesiredRule[];

export const cloudflareWafToolkit = createCloudflareWafPlanner(
  desiredRules,
  new Set(Object.values(CLOUDFLARE_WAF_EMERGENCY_RULE_REF)),
);

export const {
  cloudflareWafRuleFingerprint,
  cloudflareWafPreservationFingerprint,
  decodeManagedCloudflareWafRule,
} = cloudflareWafToolkit;
