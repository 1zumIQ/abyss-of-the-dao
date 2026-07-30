import { describe, expect, it, vi, type Mock } from 'vitest';
import {
  APPLAUSE_FIREWALL_RULES,
  type FirewallRule,
} from './applause-firewall-config';
import {
  assertFirewallMigrationPreserved,
  runApplauseFirewallSync,
  syncApplauseCloudflareWaf,
  syncApplauseFirewall,
  type CloudflareWafSyncDependencies,
  type FirewallConfig,
  type FirewallOverview,
  type FirewallSyncDependencies,
} from './sync-applause-firewall';
import {
  CLOUDFLARE_WAF_PHASES,
  CLOUDFLARE_WAF_RULE_REFS,
  cloudflareWafRuleInput,
  createCloudflareWafRules,
  type CloudflareWafPhase,
  type CloudflareWafRuleState,
  type CloudflareWafRuleset,
} from './cloudflare-waf-rules';

const UNRELATED_RULE: FirewallRule = {
  id: 'unrelated-rule',
  name: 'Unrelated rule',
  active: true,
  conditionGroup: [{
    conditions: [{ type: 'path', op: 'pre', value: '/unrelated' }],
  }],
  action: { mitigate: { action: 'deny' } },
};

function managedRules(): FirewallRule[] {
  return APPLAUSE_FIREWALL_RULES.map((rule, index) => ({
    ...rule,
    id: `managed-${index}`,
  }));
}

function config(rules: FirewallRule[]): FirewallConfig {
  return {
    id: 'active-config',
    version: 7,
    updatedAt: '2026-07-11T00:00:00.000Z',
    changes: [],
    ownerId: 'team-owner',
    projectKey: 'project-key#active',
    firewallEnabled: true,
    crs: { enabled: true },
    managedRules: { botProtection: 'log' },
    ips: [{ action: 'deny', value: '192.0.2.1' }],
    rules,
  };
}

function draftConfig(rules: FirewallRule[]): FirewallConfig {
  return {
    ...config(rules),
    id: 'draft-config',
    projectKey: 'project-key#draft',
    version: 'draft',
    updatedAt: '2026-07-11T00:01:00.000Z',
    changes: [{ action: 'rules.update', id: 'managed-0' }],
  };
}

function overview(
  active: FirewallConfig,
  draft: FirewallConfig | null = null,
): FirewallOverview {
  return { active, draft };
}

function dependencies(options: {
  overviews: FirewallOverview[];
}): FirewallSyncDependencies & {
  addRule: Mock;
  editRule: Mock;
  publish: Mock;
  discard: Mock;
  log: Mock;
} {
  return {
    readOverview: vi.fn()
      .mockImplementation(() => options.overviews.shift() ?? (() => {
        throw new Error('Unexpected Firewall overview read');
      })()),
    addRule: vi.fn(),
    editRule: vi.fn(),
    publish: vi.fn(),
    discard: vi.fn(),
    log: vi.fn(),
  };
}

describe('applause Firewall synchronization', () => {
  it('reports managed same-ID migrations during dry-run without staging changes', async () => {
    const currentManaged = managedRules();
    currentManaged[0] = { ...currentManaged[0], active: false };
    const deps = dependencies({ overviews: [overview(config(currentManaged))] });

    await syncApplauseFirewall(false, deps);

    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('1 to update'));
    expect(deps.editRule).not.toHaveBeenCalled();
    expect(deps.addRule).not.toHaveBeenCalled();
    expect(deps.publish).not.toHaveBeenCalled();
  });

  it('edits a drifted managed rule by its existing ID and publishes one verified draft', async () => {
    const desiredManaged = managedRules();
    const currentManaged = managedRules();
    currentManaged[0] = { ...currentManaged[0], active: false };
    const before = config([UNRELATED_RULE, ...currentManaged]);
    const after = {
      ...config([UNRELATED_RULE, ...desiredManaged]),
      id: 'published-config',
      version: 8,
      updatedAt: '2026-07-11T00:02:00.000Z',
    };
    const draft = draftConfig([UNRELATED_RULE, ...desiredManaged]);
    const deps = dependencies({
      overviews: [overview(before), overview(before, draft), overview(after)],
    });

    await syncApplauseFirewall(true, deps);

    expect(deps.editRule).toHaveBeenCalledTimes(1);
    expect(deps.editRule).toHaveBeenCalledWith('managed-0', APPLAUSE_FIREWALL_RULES[0]);
    expect(deps.addRule).not.toHaveBeenCalled();
    expect(deps.publish).toHaveBeenCalledTimes(1);
    expect(deps.discard).not.toHaveBeenCalled();
  });

  it('preserves a reordered draft that cannot be proven to contain only owned changes', async () => {
    const desiredManaged = managedRules();
    const currentManaged = managedRules();
    currentManaged[0] = { ...currentManaged[0], active: false };
    const before = config([UNRELATED_RULE, ...currentManaged]);
    const reorderedDraft = draftConfig([
      desiredManaged[0],
      UNRELATED_RULE,
      ...desiredManaged.slice(1),
    ]);
    const deps = dependencies({
      overviews: [
        overview(before),
        overview(before, reorderedDraft),
        overview(before, reorderedDraft),
      ],
    });

    await expect(syncApplauseFirewall(true, deps)).rejects.toThrow(/priority/u);
    expect(deps.publish).not.toHaveBeenCalled();
    expect(deps.discard).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('preserved'));
  });

  it('discards a provably owned partial draft when a later in-place edit fails', async () => {
    const desiredManaged = managedRules();
    const currentManaged = managedRules();
    currentManaged[0] = { ...currentManaged[0], active: false };
    currentManaged[1] = { ...currentManaged[1], active: false };
    const before = config([UNRELATED_RULE, ...currentManaged]);
    const partialManaged = [...currentManaged];
    partialManaged[0] = desiredManaged[0];
    const partialDraft = draftConfig([UNRELATED_RULE, ...partialManaged]);
    const deps = dependencies({
      overviews: [overview(before), overview(before, partialDraft)],
    });
    deps.editRule.mockImplementation((_id: string, _rule: FirewallRule) => {
      if (deps.editRule.mock.calls.length === 2) throw new Error('staging failed');
    });

    await expect(syncApplauseFirewall(true, deps)).rejects.toThrow('staging failed');
    expect(deps.editRule).toHaveBeenCalledTimes(2);
    expect(deps.discard).toHaveBeenCalledTimes(1);
    expect(deps.publish).not.toHaveBeenCalled();
  });

  it('does not publish or discard a draft with a concurrent unknown top-level change', async () => {
    const desiredManaged = managedRules();
    const currentManaged = managedRules();
    currentManaged[0] = { ...currentManaged[0], active: false };
    const before = config([UNRELATED_RULE, ...currentManaged]);
    const changedDraft = {
      ...draftConfig([UNRELATED_RULE, ...desiredManaged]),
      providerSpecificSetting: { mode: 'changed-concurrently' },
    };
    const deps = dependencies({
      overviews: [
        overview(before),
        overview(before, changedDraft),
        overview(before, changedDraft),
      ],
    });

    await expect(syncApplauseFirewall(true, deps)).rejects.toThrow(
      /setting or rule changed/u,
    );
    expect(deps.publish).not.toHaveBeenCalled();
    expect(deps.discard).not.toHaveBeenCalled();
  });

  it('does not publish or discard a draft with changed unknown non-managed rule fields', async () => {
    const desiredManaged = managedRules();
    const currentManaged = managedRules();
    currentManaged[0] = { ...currentManaged[0], active: false };
    const unrelatedBefore: FirewallRule = {
      ...UNRELATED_RULE,
      providerMetadata: { revision: 1 },
    };
    const unrelatedChanged: FirewallRule = {
      ...unrelatedBefore,
      providerMetadata: { revision: 2 },
    };
    const before = config([unrelatedBefore, ...currentManaged]);
    const changedDraft = draftConfig([unrelatedChanged, ...desiredManaged]);
    const deps = dependencies({
      overviews: [
        overview(before),
        overview(before, changedDraft),
        overview(before, changedDraft),
      ],
    });

    await expect(syncApplauseFirewall(true, deps)).rejects.toThrow(
      /setting or rule changed/u,
    );
    expect(deps.publish).not.toHaveBeenCalled();
    expect(deps.discard).not.toHaveBeenCalled();
  });

  it('rejects changes to unrelated Firewall settings or rules', () => {
    const before = config([UNRELATED_RULE, ...managedRules()]);
    const changed = config([
      { ...UNRELATED_RULE, active: false },
      ...managedRules(),
    ]);

    expect(() => assertFirewallMigrationPreserved(before, changed))
      .toThrow(/setting or rule changed/u);
  });
});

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
  return createCloudflareWafRules()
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

describe('applause Cloudflare WAF synchronization', () => {
  it('keeps the default dry run read-only', async () => {
    const custom = convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.custom)
      .map((rule) => (
        rule.ref === CLOUDFLARE_WAF_RULE_REFS.methodDeny
          ? { ...rule, enabled: false }
          : rule
      ));
    const deps = cloudflareDependencies([
      cloudflareRuleset(CLOUDFLARE_WAF_PHASES.custom, custom),
      cloudflareRuleset(
        CLOUDFLARE_WAF_PHASES.ratelimit,
        convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.ratelimit),
      ),
    ]);

    await syncApplauseCloudflareWaf(false, deps);

    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('1 to update'));
    expect(deps.createPhase).not.toHaveBeenCalled();
    expect(deps.updateRule).not.toHaveBeenCalled();
    expect(deps.addRule).not.toHaveBeenCalled();
  });

  it('updates owned drift and verifies unmanaged-rule preservation', async () => {
    const before = [
      UNRELATED_CLOUDFLARE_RULE,
      ...convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.custom).map((rule) => (
        rule.ref === CLOUDFLARE_WAF_RULE_REFS.methodDeny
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

    await syncApplauseCloudflareWaf(true, deps);

    expect(deps.updateRule).toHaveBeenCalledWith(
      'ruleset-http_request_firewall_custom',
      `cf-${CLOUDFLARE_WAF_RULE_REFS.methodDeny}`,
      expect.objectContaining({
        ref: CLOUDFLARE_WAF_RULE_REFS.methodDeny,
        enabled: true,
      }),
    );
    expect(deps.log).toHaveBeenCalledWith(
      expect.stringContaining('Applied and verified'),
    );
  });

  it('rejects a readback that changes an unmanaged rule', async () => {
    const before = [
      UNRELATED_CLOUDFLARE_RULE,
      ...convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.custom).map((rule) => (
        rule.ref === CLOUDFLARE_WAF_RULE_REFS.methodDeny
          ? { ...rule, enabled: false }
          : rule
      )),
    ];
    const deps = cloudflareDependencies([
      cloudflareRuleset(CLOUDFLARE_WAF_PHASES.custom, before),
      cloudflareRuleset(
        CLOUDFLARE_WAF_PHASES.ratelimit,
        convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.ratelimit),
      ),
      cloudflareRuleset(CLOUDFLARE_WAF_PHASES.custom, [
        { ...UNRELATED_CLOUDFLARE_RULE, enabled: false },
        ...convergedCloudflareRules(CLOUDFLARE_WAF_PHASES.custom),
      ]),
    ]);

    await expect(syncApplauseCloudflareWaf(true, deps))
      .rejects.toThrow('changed an unmanaged rule');
  });
});

function providerHandlers() {
  const cloudflare = vi.fn(async () => undefined);
  const vercel = vi.fn(async () => undefined);
  return {
    cloudflare,
    vercel,
    handlers: Object.freeze({ cloudflare, vercel }),
  };
}

describe('applause Firewall provider dispatch', () => {
  it('selects the Cloudflare handler', async () => {
    const { handlers, cloudflare, vercel } = providerHandlers();

    await runApplauseFirewallSync(false, 'zone-id', {
      DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
    }, handlers);

    expect(cloudflare).toHaveBeenCalledWith({
      apply: false,
      zoneId: 'zone-id',
    });
    expect(vercel).not.toHaveBeenCalled();
  });

  it('selects the Vercel handler', async () => {
    const { handlers, cloudflare, vercel } = providerHandlers();

    await runApplauseFirewallSync(true, undefined, {
      DAOYUAN_WIKI_PLATFORM_PROVIDER: 'vercel',
    }, handlers);

    expect(vercel).toHaveBeenCalledWith({
      apply: true,
      zoneId: undefined,
    });
    expect(cloudflare).not.toHaveBeenCalled();
  });

  it('fails before dispatching an unsupported provider', async () => {
    const { handlers, cloudflare, vercel } = providerHandlers();

    await expect(runApplauseFirewallSync(false, undefined, {
      DAOYUAN_WIKI_PLATFORM_PROVIDER: 'netlify',
    }, handlers)).rejects.toThrow('Invalid platform selection');

    expect(cloudflare).not.toHaveBeenCalled();
    expect(vercel).not.toHaveBeenCalled();
  });

  it('requires a zone id for Cloudflare', async () => {
    await expect(runApplauseFirewallSync(false, undefined, {
      DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
    })).rejects.toThrow('requires --zone-id or CLOUDFLARE_ZONE_ID');
  });

  it('rejects --zone-id for Vercel', async () => {
    await expect(runApplauseFirewallSync(false, 'zone-id', {
      DAOYUAN_WIKI_PLATFORM_PROVIDER: 'vercel',
    })).rejects.toThrow(
      'only valid with DAOYUAN_WIKI_PLATFORM_PROVIDER=cloudflare',
    );
  });
});
