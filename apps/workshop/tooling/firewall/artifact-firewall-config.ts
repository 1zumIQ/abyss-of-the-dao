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

function stableSerialize(value: unknown): string {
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
): string {
  return stableSerialize({
    topLevel: semanticConfigFields(config),
    rules: config.rules.filter(
      ({ name }) => !WORKSHOP_ARTIFACT_FIREWALL_RULE_NAMES.has(name),
    ),
  });
}

export type FirewallRuleUpdate = Readonly<{
  id: string;
  current: FirewallRule;
  desired: FirewallRule;
}>;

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
