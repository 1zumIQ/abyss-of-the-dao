import { describe, expect, it, vi, type Mock } from 'vitest';

import {
  CLOUDFLARE_WAF_PHASES,
  cloudflareWafRuleInput,
  createCloudflareWafRuleToolkit,
  type CloudflareWafPhase,
  type CloudflareWafRuleState,
  type CloudflareWafRuleset,
} from '@daoyuan/cloudflare-waf/rules';
import {
  syncCloudflareWafPhases,
  type CloudflareWafSyncDependencies,
} from '@daoyuan/cloudflare-waf/sync';

const FIXTURE_RULES = [
  {
    name: 'Fixture method deny',
    active: true,
    conditionGroup: [{
      conditions: [
        { type: 'environment', op: 'eq', value: 'production' },
        { type: 'method', op: 'ninc', value: ['POST'] },
      ],
    }],
    action: { mitigate: { action: 'deny' } },
  },
  {
    name: 'Fixture rate limit',
    active: true,
    conditionGroup: [{
      conditions: [
        { type: 'environment', op: 'eq', value: 'production' },
        { type: 'method', op: 'inc', value: ['GET'] },
      ],
    }],
    action: {
      mitigate: {
        action: 'rate_limit',
        rateLimit: {
          algo: 'fixed_window',
          window: 10,
          limit: 60,
          keys: ['ip', 'ja4'],
          action: 'deny',
        },
      },
    },
  },
  {
    name: 'Fixture preview emergency',
    active: false,
    conditionGroup: [{
      conditions: [
        { type: 'environment', op: 'eq', value: 'preview' },
        { type: 'method', op: 'ninc', value: ['POST'] },
      ],
    }],
    action: { mitigate: { action: 'deny' } },
  },
];

const toolkit = createCloudflareWafRuleToolkit({
  ruleRefByName: new Map([
    ['Fixture method deny', 'fixture_method_deny'],
    ['Fixture rate limit', 'fixture_rate_limit'],
    ['Fixture preview emergency', 'fixture_preview_emergency'],
  ]),
  managedRefs: new Set([
    'fixture_method_deny',
    'fixture_rate_limit',
    'fixture_preview_emergency',
  ]),
  emergencyRefs: new Set(['fixture_preview_emergency']),
  translatePathCondition: () => null,
  desiredRules: FIXTURE_RULES,
});

const desiredRules = toolkit.createCloudflareWafRules(FIXTURE_RULES);

const PHASES: readonly CloudflareWafPhase[] = [
  CLOUDFLARE_WAF_PHASES.custom,
  CLOUDFLARE_WAF_PHASES.ratelimit,
];

const OPTIONS = {
  label: 'Fixture Cloudflare WAF',
  phases: PHASES,
  toolkit,
};

const UNRELATED_CLOUDFLARE_RULE: CloudflareWafRuleState = {
  id: 'unrelated-cf',
  ref: 'third_party_rule',
  expression: 'http.request.uri.path eq "/unrelated"',
  action: 'log',
  enabled: true,
};

function convergedCloudflareRules(
  phase: CloudflareWafPhase,
): CloudflareWafRuleState[] {
  return desiredRules
    .filter((rule) => rule.phase === phase)
    .map((rule) => ({ id: `cf-${rule.ref}`, ...cloudflareWafRuleInput(rule) }));
}

function cloudflareRuleset(
  phase: CloudflareWafPhase,
  rules: CloudflareWafRuleState[],
): CloudflareWafRuleset {
  return { id: `ruleset-${phase}`, rules };
}

function cloudflareDependencies(
  readQueue: Array<CloudflareWafRuleset | null>,
): CloudflareWafSyncDependencies & {
  createPhase: Mock;
  addRule: Mock;
  updateRule: Mock;
  log: Mock;
} {
  return {
    readPhase: vi.fn(async () => {
      const value = readQueue.shift();
      if (value === undefined) throw new Error('Unexpected phase read');
      return value;
    }),
    createPhase: vi.fn(),
    addRule: vi.fn(),
    updateRule: vi.fn(),
    log: vi.fn(),
  };
}

describe('Cloudflare WAF phase synchronization', () => {
  it('keeps the default dry run read-only across all phases', async () => {
    const deps = cloudflareDependencies([
      cloudflareRuleset(CLOUDFLARE_WAF_PHASES.custom, [{
        ...convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.custom)[0]!,
        enabled: false,
      }]),
      cloudflareRuleset(
        CLOUDFLARE_WAF_PHASES.ratelimit,
        convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.ratelimit),
      ),
    ]);

    await syncCloudflareWafPhases(false, deps, OPTIONS);

    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('1 to update'));
    expect(deps.createPhase).not.toHaveBeenCalled();
    expect(deps.updateRule).not.toHaveBeenCalled();
    expect(deps.addRule).not.toHaveBeenCalled();
  });

  it('updates owned drift and verifies unmanaged-rule preservation', async () => {
    const before = [
      UNRELATED_CLOUDFLARE_RULE,
      ...convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.custom).map((rule) => (
        rule.ref === 'fixture_method_deny'
          ? { ...rule, enabled: false }
          : rule
      )),
    ];
    const readback = [
      UNRELATED_CLOUDFLARE_RULE,
      ...convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.custom),
    ];
    const deps = cloudflareDependencies([
      cloudflareRuleset(CLOUDFLARE_WAF_PHASES.custom, before),
      cloudflareRuleset(
        CLOUDFLARE_WAF_PHASES.ratelimit,
        convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.ratelimit),
      ),
      cloudflareRuleset(CLOUDFLARE_WAF_PHASES.custom, readback),
    ]);

    await syncCloudflareWafPhases(true, deps, OPTIONS);

    expect(deps.updateRule).toHaveBeenCalledWith(
      'ruleset-http_request_firewall_custom',
      'cf-fixture_method_deny',
      expect.objectContaining({
        ref: 'fixture_method_deny',
        enabled: true,
      }),
    );
    expect(deps.log).toHaveBeenCalledWith(
      expect.stringContaining('Applied and verified'),
    );
  });

  it('adds rules to existing rulesets and creates absent phases', async () => {
    const deps = cloudflareDependencies([
      cloudflareRuleset(CLOUDFLARE_WAF_PHASES.custom, [UNRELATED_CLOUDFLARE_RULE]),
      null,
      cloudflareRuleset(CLOUDFLARE_WAF_PHASES.custom, [
        UNRELATED_CLOUDFLARE_RULE,
        ...convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.custom),
      ]),
      cloudflareRuleset(
        CLOUDFLARE_WAF_PHASES.ratelimit,
        convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.ratelimit),
      ),
    ]);

    await syncCloudflareWafPhases(true, deps, OPTIONS);

    expect(deps.addRule).toHaveBeenCalledWith(
      'ruleset-http_request_firewall_custom',
      expect.objectContaining({ ref: 'fixture_method_deny' }),
    );
    expect(deps.createPhase).toHaveBeenCalledWith(
      CLOUDFLARE_WAF_PHASES.ratelimit,
      desiredRules.filter(
        (rule) => rule.phase === CLOUDFLARE_WAF_PHASES.ratelimit,
      ),
    );
  });

  it('rejects a readback that changes an unmanaged rule', async () => {
    const deps = cloudflareDependencies([
      cloudflareRuleset(CLOUDFLARE_WAF_PHASES.custom, [UNRELATED_CLOUDFLARE_RULE]),
      cloudflareRuleset(
        CLOUDFLARE_WAF_PHASES.ratelimit,
        convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.ratelimit),
      ),
      cloudflareRuleset(CLOUDFLARE_WAF_PHASES.custom, [
        { ...UNRELATED_CLOUDFLARE_RULE, enabled: false },
        ...convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.custom),
      ]),
    ]);

    await expect(syncCloudflareWafPhases(true, deps, OPTIONS))
      .rejects.toThrow('changed an unmanaged rule');
  });

  it('rejects a readback that drifts from the repository contract', async () => {
    const deps = cloudflareDependencies([
      cloudflareRuleset(CLOUDFLARE_WAF_PHASES.custom, [UNRELATED_CLOUDFLARE_RULE]),
      cloudflareRuleset(
        CLOUDFLARE_WAF_PHASES.ratelimit,
        convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.ratelimit),
      ),
      cloudflareRuleset(CLOUDFLARE_WAF_PHASES.custom, [
        UNRELATED_CLOUDFLARE_RULE,
        { ...convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.custom)[0]!, enabled: false },
      ]),
    ]);

    await expect(syncCloudflareWafPhases(true, deps, OPTIONS))
      .rejects.toThrow('readback does not match the repository contract');
  });

  it('keeps an activated emergency stop enabled during structural sync', async () => {
    const activated = convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.custom)
      .map((rule) => (
        rule.ref === 'fixture_preview_emergency'
          ? { ...rule, enabled: true }
          : rule
      ));
    const deps = cloudflareDependencies([
      cloudflareRuleset(CLOUDFLARE_WAF_PHASES.custom, activated),
      cloudflareRuleset(
        CLOUDFLARE_WAF_PHASES.ratelimit,
        convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.ratelimit),
      ),
    ]);

    await syncCloudflareWafPhases(true, deps, OPTIONS);

    expect(deps.log).toHaveBeenCalledWith(
      expect.stringContaining('already matches'),
    );
    expect(deps.updateRule).not.toHaveBeenCalled();
    expect(deps.addRule).not.toHaveBeenCalled();
  });

  it('refuses a managed ref sitting in the wrong phase', async () => {
    const misplaced = [
      ...convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.ratelimit),
      ...convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.custom),
    ];
    const deps = cloudflareDependencies([
      cloudflareRuleset(
        CLOUDFLARE_WAF_PHASES.custom,
        convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.custom),
      ),
      cloudflareRuleset(CLOUDFLARE_WAF_PHASES.ratelimit, misplaced),
    ]);

    await expect(syncCloudflareWafPhases(false, deps, OPTIONS))
      .rejects.toThrow('another phase');
  });

  it('refuses a duplicate managed ref', async () => {
    const duplicated = [
      ...convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.custom),
      ...convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.custom).filter(
        ({ ref }) => ref === 'fixture_method_deny',
      ),
    ];
    const deps = cloudflareDependencies([
      cloudflareRuleset(CLOUDFLARE_WAF_PHASES.custom, duplicated),
      cloudflareRuleset(
        CLOUDFLARE_WAF_PHASES.ratelimit,
        convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.ratelimit),
      ),
    ]);

    await expect(syncCloudflareWafPhases(false, deps, OPTIONS))
      .rejects.toThrow('Duplicate Cloudflare WAF rule ref');
  });
});
