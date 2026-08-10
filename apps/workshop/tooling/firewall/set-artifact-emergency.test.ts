import { describe, expect, it, vi, type Mock } from 'vitest';

import {
  CLOUDFLARE_WAF_PHASES,
  cloudflareWafRuleInput,
  type CloudflareWafRuleState,
  type CloudflareWafRuleset,
} from '@daoyuan/cloudflare-waf/rules';

import {
  WORKSHOP_ARTIFACT_FIREWALL_RULES,
  desiredEmergencyRule,
  type FirewallConfiguration,
  type FirewallRule,
} from './artifact-firewall-config';
import {
  CLOUDFLARE_WAF_RULE_REFS,
  createCloudflareWafRules,
} from './cloudflare-waf-rules';
import {
  runWorkshopArtifactEmergency,
  setWorkshopArtifactCloudflareEmergency,
  setWorkshopArtifactEmergency,
  type ArtifactEmergencyDependencies,
  type CloudflareWafEmergencyDependencies,
} from './set-artifact-emergency';
import type { FirewallOverview } from './sync-artifact-firewall';

function rules(): FirewallRule[] {
  return WORKSHOP_ARTIFACT_FIREWALL_RULES.map((rule, index) => ({
    ...rule,
    id: `managed-${index}`,
  }));
}

function config(value: FirewallRule[], identity = 'active'): FirewallConfiguration {
  return {
    id: identity,
    projectKey: `project#${identity}`,
    version: identity === 'active' ? 1 : identity,
    changes: identity === 'active' ? [] : [{ action: 'rules.update' }],
    firewallEnabled: true,
    rules: value,
  };
}

function overview(
  active: FirewallConfiguration,
  draft: FirewallConfiguration | null = null,
): FirewallOverview {
  return { active, draft };
}

function dependencies(
  overviews: FirewallOverview[],
): ArtifactEmergencyDependencies & {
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
    editRule: vi.fn(),
    publish: vi.fn(),
    log: vi.fn(),
  };
}

describe('Workshop artifact emergency Firewall operation', () => {
  it('requires an exact environment-specific rule ID in dry-run', async () => {
    const current = config(rules());
    const deps = dependencies([overview(current)]);
    await expect(setWorkshopArtifactEmergency({
      environment: 'preview',
      active: true,
      exactRuleId: 'managed-3',
      apply: false,
    }, deps)).rejects.toThrow('does not match');
    expect(deps.editRule).not.toHaveBeenCalled();
  });

  it('updates only Preview and verifies staged and published readback', async () => {
    const beforeRules = rules();
    const afterRules = [...beforeRules];
    afterRules[2] = {
      ...desiredEmergencyRule('preview', true),
      id: 'managed-2',
    };
    const active = config(beforeRules);
    const pending = config(afterRules, 'draft');
    const published = {
      ...config(afterRules),
      id: 'published',
      version: 2,
    };
    const deps = dependencies([
      overview(active),
      overview(active, pending),
      overview(published),
    ]);

    await setWorkshopArtifactEmergency({
      environment: 'preview',
      active: true,
      exactRuleId: 'managed-2',
      apply: true,
    }, deps);

    expect(deps.editRule).toHaveBeenCalledWith(
      'managed-2',
      desiredEmergencyRule('preview', true),
    );
    expect(deps.publish).toHaveBeenCalledOnce();
    expect(afterRules[3]!.active).toBe(false);
  });

  it('fails closed when another rule changes in the staged draft', async () => {
    const beforeRules = rules();
    const changed = [...beforeRules];
    changed[2] = {
      ...desiredEmergencyRule('preview', true),
      id: 'managed-2',
    };
    changed[3] = { ...changed[3]!, active: true };
    const active = config(beforeRules);
    const deps = dependencies([
      overview(active),
      overview(active, config(changed, 'draft')),
    ]);

    await expect(setWorkshopArtifactEmergency({
      environment: 'preview',
      active: true,
      exactRuleId: 'managed-2',
      apply: true,
    }, deps)).rejects.toThrow('another Firewall rule');
    expect(deps.publish).not.toHaveBeenCalled();
  });
});

function convergedCloudflareRules(): CloudflareWafRuleState[] {
  return createCloudflareWafRules()
    .filter((rule) => rule.phase === CLOUDFLARE_WAF_PHASES.custom)
    .map((rule) => ({ id: `cf-${rule.ref}`, ...cloudflareWafRuleInput(rule) }));
}

function cloudflareRuleset(
  value: CloudflareWafRuleState[],
): CloudflareWafRuleset {
  return { id: 'ruleset-custom', rules: value };
}

function cloudflareDependencies(
  readQueue: Array<CloudflareWafRuleset | null>,
): CloudflareWafEmergencyDependencies & {
  updateRule: Mock;
  log: Mock;
} {
  return {
    readPhase: vi.fn(async () => {
      const value = readQueue.shift();
      if (value === undefined) throw new Error('Unexpected phase read');
      return value;
    }),
    updateRule: vi.fn(),
    log: vi.fn(),
  };
}

describe('Workshop artifact emergency Cloudflare WAF operation', () => {
  it('resolves the rule by its stable ref and defaults to a dry run', async () => {
    const deps = cloudflareDependencies([
      cloudflareRuleset(convergedCloudflareRules()),
    ]);

    await setWorkshopArtifactCloudflareEmergency(
      { environment: 'preview', active: true, apply: false },
      deps,
    );

    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining(
      CLOUDFLARE_WAF_RULE_REFS.previewEmergency,
    ));
    expect(deps.updateRule).not.toHaveBeenCalled();
  });

  it('enables only the Preview emergency stop and verifies the readback', async () => {
    const after = convergedCloudflareRules().map((rule) => (
      rule.ref === CLOUDFLARE_WAF_RULE_REFS.previewEmergency
        ? { ...rule, enabled: true }
        : rule
    ));
    const deps = cloudflareDependencies([
      cloudflareRuleset(convergedCloudflareRules()),
      cloudflareRuleset(after),
    ]);

    await setWorkshopArtifactCloudflareEmergency(
      { environment: 'preview', active: true, apply: true },
      deps,
    );

    expect(deps.updateRule).toHaveBeenCalledTimes(1);
    expect(deps.updateRule).toHaveBeenCalledWith(
      'ruleset-custom',
      'cf-daoyuan_workshop_artifact_preview_emergency_stop',
      expect.objectContaining({
        ref: CLOUDFLARE_WAF_RULE_REFS.previewEmergency,
        enabled: true,
      }),
    );
    expect(deps.log).toHaveBeenCalledWith(
      expect.stringContaining('applied and verified'),
    );
  });

  it('does not write when the rule already has the requested state', async () => {
    const deps = cloudflareDependencies([
      cloudflareRuleset(convergedCloudflareRules()),
    ]);

    await setWorkshopArtifactCloudflareEmergency(
      { environment: 'production', active: false, apply: true },
      deps,
    );

    expect(deps.log).toHaveBeenCalledWith(
      expect.stringContaining('already has the requested state'),
    );
    expect(deps.updateRule).not.toHaveBeenCalled();
  });

  it('fails closed when the emergency rule structure drifted', async () => {
    const drifted = convergedCloudflareRules().map((rule) => (
      rule.ref === CLOUDFLARE_WAF_RULE_REFS.previewEmergency
        ? { ...rule, expression: 'http.request.uri.path eq "/other"' }
        : rule
    ));
    const deps = cloudflareDependencies([cloudflareRuleset(drifted)]);

    await expect(setWorkshopArtifactCloudflareEmergency(
      { environment: 'preview', active: true, apply: true },
      deps,
    )).rejects.toThrow('structure has drifted');
    expect(deps.updateRule).not.toHaveBeenCalled();
  });

  it('fails closed when another rule changes in the readback', async () => {
    const after = convergedCloudflareRules().map((rule) => {
      if (rule.ref === CLOUDFLARE_WAF_RULE_REFS.previewEmergency) {
        return { ...rule, enabled: true };
      }
      if (rule.ref === CLOUDFLARE_WAF_RULE_REFS.methodDeny) {
        return { ...rule, enabled: false };
      }
      return rule;
    });
    const deps = cloudflareDependencies([
      cloudflareRuleset(convergedCloudflareRules()),
      cloudflareRuleset(after),
    ]);

    await expect(setWorkshopArtifactCloudflareEmergency(
      { environment: 'preview', active: true, apply: true },
      deps,
    )).rejects.toThrow('another Cloudflare WAF rule');
  });

  it('fails closed when the phase ruleset is missing', async () => {
    const deps = cloudflareDependencies([null]);

    await expect(setWorkshopArtifactCloudflareEmergency(
      { environment: 'preview', active: true, apply: true },
      deps,
    )).rejects.toThrow('ruleset is missing');
    expect(deps.updateRule).not.toHaveBeenCalled();
  });
});

describe('Workshop artifact emergency provider dispatch', () => {
  const input = {
    environment: 'preview' as const,
    active: true,
    exactRuleId: undefined,
    zoneId: undefined,
    apply: false,
  };

  function providerHandlers() {
    const cloudflare = vi.fn(async () => undefined);
    const vercel = vi.fn(async () => undefined);
    return {
      cloudflare,
      vercel,
      handlers: Object.freeze({ cloudflare, vercel }),
    };
  }

  it('selects the Cloudflare handler', async () => {
    const { handlers, cloudflare, vercel } = providerHandlers();
    const cloudflareInput = { ...input, zoneId: 'zone-id' };

    await runWorkshopArtifactEmergency(cloudflareInput, {
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
    }, handlers);

    expect(cloudflare).toHaveBeenCalledWith(cloudflareInput);
    expect(vercel).not.toHaveBeenCalled();
  });

  it('selects the Vercel handler', async () => {
    const { handlers, cloudflare, vercel } = providerHandlers();
    const vercelInput = { ...input, exactRuleId: 'managed-2' };

    await runWorkshopArtifactEmergency(vercelInput, {
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'vercel',
    }, handlers);

    expect(vercel).toHaveBeenCalledWith(vercelInput);
    expect(cloudflare).not.toHaveBeenCalled();
  });

  it('fails closed when the provider variable is unset', async () => {
    const { handlers, cloudflare, vercel } = providerHandlers();

    await expect(runWorkshopArtifactEmergency(input, {}, handlers))
      .rejects.toThrow('Invalid platform selection');

    expect(cloudflare).not.toHaveBeenCalled();
    expect(vercel).not.toHaveBeenCalled();
  });

  it('requires --rule-id for Vercel', async () => {
    await expect(runWorkshopArtifactEmergency(input, {
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'vercel',
    })).rejects.toThrow('requires --rule-id');
  });

  it('rejects --rule-id for Cloudflare', async () => {
    await expect(runWorkshopArtifactEmergency({
      ...input,
      exactRuleId: 'managed-2',
      zoneId: 'zone-id',
    }, {
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
    })).rejects.toThrow('only valid with DAOYUAN_WORKSHOP_PLATFORM_PROVIDER=vercel');
  });

  it('requires a zone id for Cloudflare', async () => {
    await expect(runWorkshopArtifactEmergency(input, {
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
    })).rejects.toThrow('requires --zone-id or CLOUDFLARE_ZONE_ID');
  });
});
