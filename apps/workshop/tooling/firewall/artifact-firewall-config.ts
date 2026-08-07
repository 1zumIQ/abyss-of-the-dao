import {
  canonicalizeFirewallRule,
  firewallPreservationFingerprint as sharedFirewallPreservationFingerprint,
  firewallRuleFingerprint as sharedFirewallRuleFingerprint,
  rawFirewallFingerprint,
  type FirewallConfiguration,
  type FirewallCondition,
  type FirewallRule,
  type FirewallRuleUpdate,
} from '@daoyuan/cloudflare-waf/fingerprint';

export type {
  FirewallCondition,
  FirewallConfiguration,
  FirewallRule,
  FirewallRuleUpdate,
};
export { canonicalizeFirewallRule, rawFirewallFingerprint };

export const WORKSHOP_ARTIFACT_FIREWALL_PATH =
  '^/workshop/api/registry/packages/[^/]+/releases/[^/]+/artifact/?$';

const deployedEnvironments: FirewallCondition = {
  type: 'environment',
  op: 'inc',
  value: ['preview', 'production'],
};

function rateLimitAction() {
  return {
    mitigate: {
      action: 'rate_limit',
      rateLimit: {
        algo: 'fixed_window',
        window: 10,
        limit: 50,
        keys: ['ip', 'ja4'],
        action: 'deny',
      },
    },
  };
}

export const WORKSHOP_ARTIFACT_FIREWALL_RULES: readonly FirewallRule[] =
  Object.freeze([
    {
      name: 'Workshop artifact unsupported method deny',
      description: 'Deny unsupported methods on the canonical artifact route',
      active: true,
      conditionGroup: [{
        conditions: [
          deployedEnvironments,
          { type: 'path', op: 're', value: WORKSHOP_ARTIFACT_FIREWALL_PATH },
          { type: 'method', op: 'ninc', value: ['GET', 'HEAD'] },
        ],
      }],
      action: { mitigate: { action: 'deny' } },
    },
    {
      name: 'Workshop artifact GET HEAD rate limit',
      description: 'Rate limit artifact entry requests per IP and JA4',
      active: true,
      conditionGroup: [{
        conditions: [
          deployedEnvironments,
          { type: 'method', op: 'inc', value: ['GET', 'HEAD'] },
          { type: 'path', op: 're', value: WORKSHOP_ARTIFACT_FIREWALL_PATH },
        ],
      }],
      action: rateLimitAction(),
    },
    {
      name: 'Workshop artifact Preview emergency stop',
      description: 'Inactive emergency deny for the Preview artifact route',
      active: false,
      conditionGroup: [{
        conditions: [
          { type: 'environment', op: 'eq', value: 'preview' },
          { type: 'path', op: 're', value: WORKSHOP_ARTIFACT_FIREWALL_PATH },
        ],
      }],
      action: { mitigate: { action: 'deny' } },
    },
    {
      name: 'Workshop artifact Production emergency stop',
      description: 'Inactive emergency deny for the Production artifact route',
      active: false,
      conditionGroup: [{
        conditions: [
          { type: 'environment', op: 'eq', value: 'production' },
          { type: 'path', op: 're', value: WORKSHOP_ARTIFACT_FIREWALL_PATH },
        ],
      }],
      action: { mitigate: { action: 'deny' } },
    },
  ]);

export const WORKSHOP_ARTIFACT_FIREWALL_RULE_NAMES = new Set(
  WORKSHOP_ARTIFACT_FIREWALL_RULES.map(({ name }) => name),
);

export const WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME = Object.freeze({
  preview: 'Workshop artifact Preview emergency stop',
  production: 'Workshop artifact Production emergency stop',
} as const);

export function firewallRuleFingerprint(rule: FirewallRule): string {
  return sharedFirewallRuleFingerprint(rule);
}

export function firewallPreservationFingerprint(
  config: FirewallConfiguration,
): string {
  return sharedFirewallPreservationFingerprint(
    config,
    WORKSHOP_ARTIFACT_FIREWALL_RULE_NAMES,
  );
}

function isEmergencyRule(name: string): boolean {
  return Object.values(WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME).includes(
    name as typeof WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME.preview,
  );
}

function structuralDesiredRule(
  desired: FirewallRule,
  current?: FirewallRule,
): FirewallRule {
  return current && isEmergencyRule(desired.name)
    ? { ...desired, active: current.active }
    : desired;
}

export function planWorkshopArtifactFirewallRules(
  currentRules: readonly FirewallRule[],
): Readonly<{
  add: readonly FirewallRule[];
  reuse: readonly FirewallRule[];
  update: readonly FirewallRuleUpdate[];
}> {
  const add: FirewallRule[] = [];
  const reuse: FirewallRule[] = [];
  const update: FirewallRuleUpdate[] = [];
  for (const baseline of WORKSHOP_ARTIFACT_FIREWALL_RULES) {
    const matches = currentRules.filter(({ name }) => name === baseline.name);
    if (matches.length > 1) {
      throw new Error(`Duplicate Firewall rule name: ${baseline.name}`);
    }
    if (matches.length === 0) {
      add.push(baseline);
      continue;
    }
    const current = matches[0]!;
    const desired = structuralDesiredRule(baseline, current);
    if (firewallRuleFingerprint(current) === firewallRuleFingerprint(desired)) {
      reuse.push(current);
      continue;
    }
    if (!current.id) {
      throw new Error(
        `Firewall rule cannot be updated without an ID: ${baseline.name}`,
      );
    }
    update.push({ id: current.id, current, desired });
  }
  return Object.freeze({ add, reuse, update });
}

export function desiredEmergencyRule(
  environment: keyof typeof WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME,
  active: boolean,
): FirewallRule {
  const name = WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME[environment];
  const baseline = WORKSHOP_ARTIFACT_FIREWALL_RULES.find(
    (rule) => rule.name === name,
  );
  if (!baseline) throw new TypeError('Emergency Firewall baseline is missing');
  return { ...baseline, active };
}
