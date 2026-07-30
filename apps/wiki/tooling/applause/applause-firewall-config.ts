export type FirewallCondition = {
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
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

export type FirewallConfiguration = {
  rules: FirewallRule[];
  [key: string]: unknown;
};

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

function unexpectedRecordFields(
  value: unknown,
  allowedKeys: ReadonlySet<string>,
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !allowedKeys.has(key)),
  );
}

const RULE_FIELDS = new Set([
  'id',
  'name',
  'description',
  'active',
  'conditionGroup',
  'action',
  'valid',
  'validationErrors',
]);
const ACTION_FIELDS = new Set(['mitigate']);
const MITIGATE_FIELDS = new Set(['action', 'rateLimit', 'redirect', 'actionDuration']);
const RATE_LIMIT_FIELDS = new Set(['algo', 'window', 'limit', 'keys', 'action']);
const CONDITION_GROUP_FIELDS = new Set(['conditions']);
const CONDITION_FIELDS = new Set(['type', 'op', 'value', 'key', 'neg']);

function unexpectedManagedRuleFields(rule: FirewallRule): unknown {
  const mitigate = rule.action.mitigate;
  const rateLimit = mitigate.rateLimit;
  return {
    rule: {
      ...unexpectedRecordFields(rule, RULE_FIELDS),
      ...(rule.valid === undefined || rule.valid === true ? {} : { valid: rule.valid }),
      ...(rule.validationErrors === undefined || rule.validationErrors === null
        ? {}
        : { validationErrors: rule.validationErrors }),
    },
    action: unexpectedRecordFields(rule.action, ACTION_FIELDS),
    mitigate: {
      ...unexpectedRecordFields(mitigate, MITIGATE_FIELDS),
      ...(mitigate.redirect === undefined || mitigate.redirect === null
        ? {}
        : { redirect: mitigate.redirect }),
      ...(mitigate.actionDuration === undefined || mitigate.actionDuration === null
        ? {}
        : { actionDuration: mitigate.actionDuration }),
    },
    rateLimit: rateLimit == null
      ? {}
      : unexpectedRecordFields(rateLimit, RATE_LIMIT_FIELDS),
    conditionGroups: rule.conditionGroup.map((group) => ({
      group: unexpectedRecordFields(group, CONDITION_GROUP_FIELDS),
      conditions: group.conditions.map((condition) => (
        unexpectedRecordFields(condition, CONDITION_FIELDS)
      )),
    })),
  };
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
  return stableSerialize({
    rule: canonicalizeFirewallRule(rule),
    unexpected: unexpectedManagedRuleFields(rule),
  });
}

export function rawFirewallFingerprint(value: unknown): string {
  return stableSerialize(value);
}

// Active and draft configs have different server-owned identities and change journals.
// Everything else, including future unknown fields, remains part of preservation checks.
const FIREWALL_CONFIG_SERVER_METADATA_FIELDS = new Set([
  'changes',
  'id',
  'projectKey',
  'updatedAt',
  'version',
]);

function semanticFirewallConfigFields(
  config: FirewallConfiguration,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(config).filter(([key]) => (
      key !== 'rules' && !FIREWALL_CONFIG_SERVER_METADATA_FIELDS.has(key)
    )),
  );
}

export type FirewallRuleUpdate = {
  id: string;
  current: FirewallRule;
  desired: FirewallRule;
};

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

export function firewallPreservationFingerprint(config: FirewallConfiguration): string {
  return stableSerialize({
    topLevel: semanticFirewallConfigFields(config),
    rules: config.rules
      .filter((rule) => !APPLAUSE_FIREWALL_RULE_NAMES.has(rule.name))
      .map((rule) => rule),
  });
}
