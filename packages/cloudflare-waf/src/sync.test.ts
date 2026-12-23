import { describe, expect, it, vi, type Mock } from 'vitest';

import {
  CLOUDFLARE_WAF_PHASES,
  cloudflareWafRuleInput,
  createCloudflareWafPlanner,
  type CloudflareWafDesiredRule,
  type CloudflareWafPhase,
  type CloudflareWafRuleState,
  type CloudflareWafRuleset,
} from '@daoyuan/cloudflare-waf/rules';
import {
  syncCloudflareWafPhases,
  type CloudflareWafSyncDependencies,
} from '@daoyuan/cloudflare-waf/sync';

const desiredRules: readonly CloudflareWafDesiredRule[] = [
  {
    ref: 'fixture_method_deny',
    description: 'Fixture method deny',
    expression: '(http.host eq "daoyuan.mayuworld.com" and (not http.request.method in {"POST"}))',
    phase: CLOUDFLARE_WAF_PHASES.custom,
    action: 'block',
    enabled: true,
  },
  {
    ref: 'fixture_rate_limit',
    description: 'Fixture rate limit',
    expression: '(http.host eq "daoyuan.mayuworld.com" and http.request.method in {"GET"})',
    phase: CLOUDFLARE_WAF_PHASES.ratelimit,
    action: 'block',
    enabled: true,
    ratelimit: {
      characteristics: ['cf.colo.id', 'ip.src'],
      period: 10,
      requests_per_period: 60,
      mitigation_timeout: 10,
    },
  },
  {
    ref: 'fixture_preview_emergency',
    description: 'Fixture preview emergency',
    expression: '(http.host eq "preview.example.com" and (not http.request.method in {"POST"}))',
    phase: CLOUDFLARE_WAF_PHASES.custom,
    action: 'block',
    enabled: false,
  },
];

const toolkit = createCloudflareWafPlanner(
  desiredRules,
  new Set(['fixture_preview_emergency']),
);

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

  it('says how much of the plan already applies when a write fails', async () => {
    const deps = cloudflareDependencies([cloudflareRuleset(CLOUDFLARE_WAF_PHASES.custom, []), null]);
    const refused = new Error('refused');
    deps.createPhase.mockRejectedValue(refused);

    await expect(syncCloudflareWafPhases(true, deps, OPTIONS)).rejects.toMatchObject({
      message: expect.stringContaining('after 2 of 3 changes'),
      cause: refused,
    });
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
