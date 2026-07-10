type FirewallCondition = {
  type: string;
  op: string;
  value?: string | string[];
  key?: string;
  neg?: boolean;
};

export type FirewallRule = {
  id?: string;
  name: string;
  description?: string;
  active: boolean;
  conditionGroup: Array<{ conditions: FirewallCondition[] }>;
  action: {
    mitigate: {
      action: string;
      rateLimit?: {
        algo: string;
        window: number;
        limit: number;
        keys: string[];
        action: string;
      } | null;
    };
  };
};

const DEPLOYED_ENVIRONMENTS: FirewallCondition = {
  type: 'environment',
  op: 'inc',
  value: ['preview', 'production'],
};

const ALL_APPLAUSE_PATH = '^/api/v1/characters/(?:applause|[^/]+/applause)/?$';
const BULK_APPLAUSE_PATH = '^/api/v1/characters/applause/?$';
const SINGLE_APPLAUSE_PATH = '^/api/v1/characters/[^/]+/applause/?$';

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
          { type: 'path', op: 're', value: BULK_APPLAUSE_PATH },
          { type: 'method', op: 'ninc', value: ['GET', 'HEAD', 'POST'] },
        ],
      },
      {
        conditions: [
          DEPLOYED_ENVIRONMENTS,
          { type: 'path', op: 're', value: SINGLE_APPLAUSE_PATH },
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
        { type: 'path', op: 're', value: ALL_APPLAUSE_PATH },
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
        { type: 'path', op: 're', value: BULK_APPLAUSE_PATH },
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

function canonicalCondition(condition: FirewallCondition): FirewallCondition {
  return {
    type: condition.type,
    op: condition.op,
    ...(condition.key === undefined ? {} : { key: condition.key }),
    ...(condition.neg === undefined ? {} : { neg: condition.neg }),
    ...(condition.value === undefined
      ? {}
      : { value: Array.isArray(condition.value) ? [...condition.value].sort() : condition.value }),
  };
}

function stableSerialize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => (
      `${JSON.stringify(key)}:${stableSerialize(record[key])}`
    )).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function canonicalizeFirewallRule(rule: FirewallRule): FirewallRule {
  const groups = rule.conditionGroup.map(({ conditions }) => ({
    conditions: conditions
      .map(canonicalCondition)
      .sort((left, right) => stableSerialize(left).localeCompare(stableSerialize(right))),
  })).sort((left, right) => stableSerialize(left).localeCompare(stableSerialize(right)));
  const rateLimit = rule.action.mitigate.rateLimit;

  return {
    name: rule.name,
    ...(rule.description === undefined ? {} : { description: rule.description }),
    active: rule.active,
    conditionGroup: groups,
    action: {
      mitigate: {
        action: rule.action.mitigate.action,
        ...(rateLimit == null ? {} : {
          rateLimit: {
            algo: rateLimit.algo,
            window: rateLimit.window,
            limit: rateLimit.limit,
            keys: [...rateLimit.keys].sort(),
            action: rateLimit.action,
          },
        }),
      },
    },
  };
}

export function firewallRuleFingerprint(rule: FirewallRule): string {
  return stableSerialize(canonicalizeFirewallRule(rule));
}

export function planApplauseFirewallRules(currentRules: FirewallRule[]): {
  add: FirewallRule[];
  reuse: FirewallRule[];
} {
  const add: FirewallRule[] = [];
  const reuse: FirewallRule[] = [];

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
      throw new Error(`Firewall rule differs from the repository contract: ${desired.name}`);
    }
    reuse.push(matches[0]);
  }

  return { add, reuse };
}

export function firewallPreservationFingerprint(config: {
  firewallEnabled?: boolean;
  crs?: unknown;
  managedRules?: unknown;
  ips?: unknown;
  rules: FirewallRule[];
}): string {
  return stableSerialize({
    firewallEnabled: config.firewallEnabled,
    crs: config.crs,
    managedRules: config.managedRules,
    ips: config.ips,
    rules: config.rules
      .filter((rule) => !APPLAUSE_FIREWALL_RULE_NAMES.has(rule.name))
      .map((rule) => ({ id: rule.id, rule: canonicalizeFirewallRule(rule) })),
  });
}
