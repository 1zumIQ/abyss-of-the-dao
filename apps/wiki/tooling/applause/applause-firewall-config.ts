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

const DEPLOYED_ENVIRONMENTS: FirewallCondition = {
  type: 'environment',
  op: 'inc',
  value: ['preview', 'production'],
};

const ALL_APPLAUSE_PATH = '^/api/v1/characters/applause(?:/(?:quota|rankings(?:/weekly)?))?/?$';
const WRITE_APPLAUSE_PATH = '^/api/v1/characters/applause/?$';
const READ_APPLAUSE_PATH = '^/api/v1/characters/applause/(?:quota|rankings(?:/weekly)?)/?$';

function rateLimitAction(limit: number) {
  return {
    mitigate: {
      action: 'rate_limit',
      rateLimit: {
        algo: 'fixed_window',
        window: 10,
        limit,
        keys: ['ip', 'ja4'],
        action: 'deny',
      },
    },
  };
}

export const APPLAUSE_FIREWALL_RULES: FirewallRule[] = [
  {
    name: 'Applause API unsupported method deny',
    description: 'Deny unsupported methods only on deployed applause API routes',
    active: true,
    conditionGroup: [
      {
        conditions: [
          DEPLOYED_ENVIRONMENTS,
          { type: 'path', op: 're', value: WRITE_APPLAUSE_PATH },
          { type: 'method', op: 'ninc', value: ['POST'] },
        ],
      },
      {
        conditions: [
          DEPLOYED_ENVIRONMENTS,
          { type: 'path', op: 're', value: READ_APPLAUSE_PATH },
          { type: 'method', op: 'ninc', value: ['GET', 'HEAD'] },
        ],
      },
    ],
    action: { mitigate: { action: 'deny' } },
  },
  {
    name: 'Applause API GET HEAD rate limit',
    description: 'Rate limit applause reads per IP and JA4 in deployed environments',
    active: true,
    conditionGroup: [{
      conditions: [
        DEPLOYED_ENVIRONMENTS,
        { type: 'method', op: 'inc', value: ['GET', 'HEAD'] },
        { type: 'path', op: 're', value: READ_APPLAUSE_PATH },
      ],
    }],
    action: rateLimitAction(60),
  },
  {
    name: 'Applause API POST rate limit',
    description: 'Rate limit applause writes per IP and JA4 in deployed environments',
    active: true,
    conditionGroup: [{
      conditions: [
        DEPLOYED_ENVIRONMENTS,
        { type: 'method', op: 'eq', value: 'POST' },
        { type: 'path', op: 're', value: WRITE_APPLAUSE_PATH },
      ],
    }],
    action: rateLimitAction(30),
  },
  {
    name: 'Applause API Preview emergency stop',
    description: 'Inactive emergency deny for Preview applause API routes',
    active: false,
    conditionGroup: [{
      conditions: [
        { type: 'environment', op: 'eq', value: 'preview' },
        { type: 'path', op: 're', value: ALL_APPLAUSE_PATH },
      ],
    }],
    action: { mitigate: { action: 'deny' } },
  },
  {
    name: 'Applause API Production emergency stop',
    description: 'Inactive emergency deny for Production applause API routes',
    active: false,
    conditionGroup: [{
      conditions: [
        { type: 'environment', op: 'eq', value: 'production' },
        { type: 'path', op: 're', value: ALL_APPLAUSE_PATH },
      ],
    }],
    action: { mitigate: { action: 'deny' } },
  },
];

export const APPLAUSE_FIREWALL_RULE_NAMES = new Set(
  APPLAUSE_FIREWALL_RULES.map((rule) => rule.name),
);

export function firewallRuleFingerprint(rule: FirewallRule): string {
  return sharedFirewallRuleFingerprint(rule);
}

export function firewallPreservationFingerprint(
  config: FirewallConfiguration,
): string {
  return sharedFirewallPreservationFingerprint(
    config,
    APPLAUSE_FIREWALL_RULE_NAMES,
  );
}

export function planApplauseFirewallRules(currentRules: FirewallRule[]): {
  add: FirewallRule[];
  reuse: FirewallRule[];
  update: FirewallRuleUpdate[];
} {
  const add: FirewallRule[] = [];
  const reuse: FirewallRule[] = [];
  const update: FirewallRuleUpdate[] = [];

  for (const desired of APPLAUSE_FIREWALL_RULES) {
    const matches = currentRules.filter((rule) => rule.name === desired.name);
    if (matches.length > 1) {
      throw new Error(`Duplicate Firewall rule name: ${desired.name}`);
    }
    if (matches.length === 0) {
      add.push(desired);
      continue;
    }
    if (firewallRuleFingerprint(matches[0]) !== firewallRuleFingerprint(desired)) {
      const id = matches[0].id;
      if (!id) {
        throw new Error(`Firewall rule cannot be updated without an ID: ${desired.name}`);
      }
      update.push({ id, current: matches[0], desired });
      continue;
    }
    reuse.push(matches[0]);
  }

  return { add, reuse, update };
}
