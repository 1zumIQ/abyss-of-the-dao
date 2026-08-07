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

export type FirewallRuleUpdate = Readonly<{
  id: string;
  current: FirewallRule;
  desired: FirewallRule;
}>;

export function stableSerialize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Readonly<Record<string, unknown>>;
    return `{${Object.keys(record).sort().map((key) => (
      `${JSON.stringify(key)}:${stableSerialize(record[key])}`
    )).join(',')}}`;
  }
  return JSON.stringify(value);
}

function canonicalCondition(condition: FirewallCondition): FirewallCondition {
  return {
    type: condition.type,
    op: condition.op,
    ...(condition.key === undefined ? {} : { key: condition.key }),
    ...(condition.neg === undefined ? {} : { neg: condition.neg }),
    ...(condition.value === undefined
      ? {}
      : {
          value: Array.isArray(condition.value)
            ? [...condition.value].sort()
            : condition.value,
        }),
  };
}

function unexpectedRecordFields(
  value: unknown,
  allowed: ReadonlySet<string>,
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !allowed.has(key)),
  );
}

const ruleFields = new Set([
  'id',
  'name',
  'description',
  'active',
  'conditionGroup',
  'action',
  'valid',
  'validationErrors',
]);
const actionFields = new Set(['mitigate']);
const mitigateFields = new Set([
  'action',
  'rateLimit',
  'redirect',
  'actionDuration',
]);
const rateLimitFields = new Set(['algo', 'window', 'limit', 'keys', 'action']);
const conditionGroupFields = new Set(['conditions']);
const conditionFields = new Set(['type', 'op', 'value', 'key', 'neg']);

function unexpectedManagedRuleFields(rule: FirewallRule): unknown {
  const mitigate = rule.action.mitigate;
  const rateLimit = mitigate.rateLimit;
  return {
    rule: {
      ...unexpectedRecordFields(rule, ruleFields),
      ...(rule.valid === undefined || rule.valid === true
        ? {}
        : { valid: rule.valid }),
      ...(rule.validationErrors === undefined || rule.validationErrors === null
        ? {}
        : { validationErrors: rule.validationErrors }),
    },
    action: unexpectedRecordFields(rule.action, actionFields),
    mitigate: {
      ...unexpectedRecordFields(mitigate, mitigateFields),
      ...(mitigate.redirect === undefined || mitigate.redirect === null
        ? {}
        : { redirect: mitigate.redirect }),
      ...(mitigate.actionDuration === undefined
        || mitigate.actionDuration === null
        ? {}
        : { actionDuration: mitigate.actionDuration }),
    },
    rateLimit: rateLimit == null
      ? {}
      : unexpectedRecordFields(rateLimit, rateLimitFields),
    groups: rule.conditionGroup.map((group) => ({
      group: unexpectedRecordFields(group, conditionGroupFields),
      conditions: group.conditions.map((condition) => (
        unexpectedRecordFields(condition, conditionFields)
      )),
    })),
  };
}

export function canonicalizeFirewallRule(rule: FirewallRule): FirewallRule {
  const groups = rule.conditionGroup.map(({ conditions }) => ({
    conditions: conditions
      .map(canonicalCondition)
      .sort((left, right) => (
        stableSerialize(left).localeCompare(stableSerialize(right))
      )),
  })).sort((left, right) => (
    stableSerialize(left).localeCompare(stableSerialize(right))
  ));
  const rateLimit = rule.action.mitigate.rateLimit;
  return {
    name: rule.name,
    ...(rule.description === undefined
      ? {}
      : { description: rule.description }),
    active: rule.active,
    conditionGroup: groups,
    action: {
      mitigate: {
        action: rule.action.mitigate.action,
        ...(rateLimit == null
          ? {}
          : {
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

// Active and draft configs have different server-owned identities and change
// journals. Everything else, including future unknown fields, remains part of
// preservation checks.
const configServerMetadataFields = new Set([
  'changes',
  'id',
  'projectKey',
  'updatedAt',
  'version',
]);

function semanticConfigFields(
  config: FirewallConfiguration,
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(config).filter(([key]) => (
    key !== 'rules' && !configServerMetadataFields.has(key)
  )));
}

export function firewallPreservationFingerprint(
  config: FirewallConfiguration,
  managedRuleNames: ReadonlySet<string>,
): string {
  return stableSerialize({
    topLevel: semanticConfigFields(config),
    rules: config.rules.filter(
      ({ name }) => !managedRuleNames.has(name),
    ),
  });
}
