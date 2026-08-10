import { describe, expect, it, vi, type Mock } from 'vitest';

import {
  WORKSHOP_ARTIFACT_FIREWALL_RULES,
  type FirewallConfiguration,
  type FirewallRule,
} from './artifact-firewall-config';
import {
  decodeFirewallOverview,
  runWorkshopArtifactFirewallSync,
  syncWorkshopArtifactFirewall,
  type FirewallOverview,
  type FirewallSyncDependencies,
} from './sync-artifact-firewall';

const unrelatedRule: FirewallRule = {
  id: 'unrelated',
  name: 'Unrelated rule',
  active: true,
  conditionGroup: [{
    conditions: [{ type: 'path', op: 'pre', value: '/unrelated' }],
  }],
  action: { mitigate: { action: 'deny' } },
  providerMetadata: { revision: 1 },
};

function managedRules(): FirewallRule[] {
  return WORKSHOP_ARTIFACT_FIREWALL_RULES.map((rule, index) => ({
    ...rule,
    id: `managed-${index}`,
  }));
}

function config(rules: FirewallRule[]): FirewallConfiguration {
  return {
    id: 'active',
    projectKey: 'project#active',
    version: 7,
    updatedAt: '2026-07-24T00:00:00.000Z',
    changes: [],
    firewallEnabled: true,
    unknownSetting: { preserve: true },
    rules,
  };
}

function draft(rules: FirewallRule[]): FirewallConfiguration {
  return {
    ...config(rules),
    id: 'draft',
    projectKey: 'project#draft',
    version: 'draft',
    changes: [{ action: 'rules.update' }],
  };
}

function initialDraft(
  rules: FirewallRule[],
  changes: unknown[] = WORKSHOP_ARTIFACT_FIREWALL_RULES.map((rule) => ({
    action: 'rules.insert',
    value: { name: rule.name },
  })),
): FirewallConfiguration {
  return {
    id: 'draft',
    projectKey: 'project#draft',
    version: 1,
    updatedAt: '2026-07-24T00:00:00.000Z',
    changes,
    firewallEnabled: true,
    providerDefault: { materialized: true },
    rules,
  };
}

function overview(
  active: FirewallConfiguration,
  pending: FirewallConfiguration | null = null,
): FirewallOverview {
  return { active, draft: pending };
}

function dependencies(
  overviews: FirewallOverview[],
): FirewallSyncDependencies & {
  addRule: Mock;
  editRule: Mock;
  publish: Mock;
  log: Mock;
} {
  return {
    readOverview: vi.fn(async () => {
      const value = overviews.shift();
      if (!value) throw new Error('Unexpected overview read');
      return value;
    }),
    addRule: vi.fn(),
    editRule: vi.fn(),
    publish: vi.fn(),
    log: vi.fn(),
  };
}

describe('Workshop artifact Firewall synchronization', () => {
  it('decodes unknown provider fields without dropping them', () => {
    const input = overview(config([unrelatedRule]));
    expect(decodeFirewallOverview(input)).toEqual(input);
  });

  it('treats a project without an active Firewall configuration as empty', () => {
    expect(decodeFirewallOverview({
      active: null,
      draft: null,
      bypass: [],
      attackMode: { enabled: false },
    })).toEqual({
      active: { rules: [] },
      draft: null,
    });
  });

  it('defaults to a read-only dry run', async () => {
    const current = managedRules();
    current[0] = { ...current[0]!, active: false };
    const deps = dependencies([overview(config(current))]);

    await syncWorkshopArtifactFirewall(false, deps);

    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('1 to update'));
    expect(deps.editRule).not.toHaveBeenCalled();
    expect(deps.addRule).not.toHaveBeenCalled();
    expect(deps.publish).not.toHaveBeenCalled();
  });

  it('fails on an existing draft and leaves it untouched', async () => {
    const active = config(managedRules());
    const deps = dependencies([overview(active, draft(active.rules))]);

    await expect(syncWorkshopArtifactFirewall(false, deps))
      .rejects.toThrow('left untouched');
    expect(deps.editRule).not.toHaveBeenCalled();
    expect(deps.publish).not.toHaveBeenCalled();
  });

  it('publishes the exact managed rules when Vercel materializes an empty config', async () => {
    const before = { rules: [] };
    const desired = managedRules();
    const staged = initialDraft(desired);
    const after = {
      ...staged,
      id: 'published',
      projectKey: 'project#active',
      changes: [],
    };
    const deps = dependencies([
      overview(before),
      overview(before, staged),
      overview(after),
    ]);

    await syncWorkshopArtifactFirewall(true, deps);

    expect(deps.addRule).toHaveBeenCalledTimes(4);
    expect(deps.publish).toHaveBeenCalledOnce();
  });

  it('rejects an unrelated change while Vercel materializes an empty config', async () => {
    const before = { rules: [] };
    const staged = initialDraft(managedRules(), [
      ...WORKSHOP_ARTIFACT_FIREWALL_RULES.map((rule) => ({
        action: 'rules.insert',
        value: { name: rule.name },
      })),
      { action: 'firewallEnabled', value: false },
    ]);
    const deps = dependencies([
      overview(before),
      overview(before, staged),
    ]);

    await expect(syncWorkshopArtifactFirewall(true, deps))
      .rejects.toThrow('initial Firewall draft contains an unrelated change');
    expect(deps.publish).not.toHaveBeenCalled();
  });

  it('publishes verified structural drift without changing emergency state', async () => {
    const current = managedRules();
    current[0] = { ...current[0]!, active: false };
    current[2] = { ...current[2]!, active: true };
    const desired = managedRules();
    desired[2] = { ...desired[2]!, active: true };
    const before = config([unrelatedRule, ...current]);
    const staged = draft([unrelatedRule, ...desired]);
    const after = {
      ...config([unrelatedRule, ...desired]),
      id: 'published',
      version: 8,
    };
    const deps = dependencies([
      overview(before),
      overview(before, staged),
      overview(after),
    ]);

    await syncWorkshopArtifactFirewall(true, deps);

    expect(deps.editRule).toHaveBeenCalledWith(
      'managed-0',
      WORKSHOP_ARTIFACT_FIREWALL_RULES[0],
    );
    expect(deps.publish).toHaveBeenCalledOnce();
    expect(desired[2]!.active).toBe(true);
  });

  it('refuses a concurrent unrelated draft mutation before publish', async () => {
    const current = managedRules();
    current[0] = { ...current[0]!, active: false };
    const before = config([unrelatedRule, ...current]);
    const changed = {
      ...draft([unrelatedRule, ...managedRules()]),
      unknownSetting: { preserve: false },
    };
    const deps = dependencies([overview(before), overview(before, changed)]);

    await expect(syncWorkshopArtifactFirewall(true, deps))
      .rejects.toThrow('unrelated rule changed');
    expect(deps.publish).not.toHaveBeenCalled();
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

describe('Workshop artifact Firewall provider dispatch', () => {
  it('selects the Cloudflare handler', async () => {
    const { handlers, cloudflare, vercel } = providerHandlers();

    await runWorkshopArtifactFirewallSync(false, 'zone-id', {
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
    }, handlers);

    expect(cloudflare).toHaveBeenCalledWith({
      apply: false,
      zoneId: 'zone-id',
    });
    expect(vercel).not.toHaveBeenCalled();
  });

  it('selects the Vercel handler', async () => {
    const { handlers, cloudflare, vercel } = providerHandlers();

    await runWorkshopArtifactFirewallSync(true, undefined, {
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'vercel',
    }, handlers);

    expect(vercel).toHaveBeenCalledWith({
      apply: true,
      zoneId: undefined,
    });
    expect(cloudflare).not.toHaveBeenCalled();
  });

  it('fails closed when the provider variable is unset', async () => {
    const { handlers, cloudflare, vercel } = providerHandlers();

    await expect(runWorkshopArtifactFirewallSync(
      false,
      undefined,
      {},
      handlers,
    ))
      .rejects.toThrow('Invalid platform selection');

    expect(cloudflare).not.toHaveBeenCalled();
    expect(vercel).not.toHaveBeenCalled();
  });

  it('fails closed on an unsupported provider value', async () => {
    const { handlers, cloudflare, vercel } = providerHandlers();

    await expect(runWorkshopArtifactFirewallSync(
      false,
      undefined,
      { DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'netlify' },
      handlers,
    )).rejects.toThrow('Invalid platform selection');

    expect(cloudflare).not.toHaveBeenCalled();
    expect(vercel).not.toHaveBeenCalled();
  });

  it('requires a zone id for Cloudflare', async () => {
    await expect(runWorkshopArtifactFirewallSync(false, undefined, {
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
    })).rejects.toThrow('requires --zone-id or CLOUDFLARE_ZONE_ID');
  });

  it('rejects --zone-id for Vercel', async () => {
    await expect(runWorkshopArtifactFirewallSync(false, 'zone-id', {
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'vercel',
    })).rejects.toThrow('only valid with DAOYUAN_WORKSHOP_PLATFORM_PROVIDER=cloudflare');
  });
});
