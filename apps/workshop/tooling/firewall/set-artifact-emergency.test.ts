import { describe, expect, it, vi, type Mock } from 'vitest';

import {
  WORKSHOP_ARTIFACT_FIREWALL_RULES,
  desiredEmergencyRule,
  type FirewallConfiguration,
  type FirewallRule,
} from './artifact-firewall-config';
import {
  setWorkshopArtifactEmergency,
  type ArtifactEmergencyDependencies,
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
    readOverview: vi.fn(() => {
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
  it('requires an exact environment-specific rule ID in dry-run', () => {
    const current = config(rules());
    const deps = dependencies([overview(current)]);
    expect(() => setWorkshopArtifactEmergency({
      environment: 'preview',
      active: true,
      exactRuleId: 'managed-3',
      apply: false,
    }, deps)).toThrow('does not match');
    expect(deps.editRule).not.toHaveBeenCalled();
  });

  it('updates only Preview and verifies staged and published readback', () => {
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

    setWorkshopArtifactEmergency({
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

  it('fails closed when another rule changes in the staged draft', () => {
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

    expect(() => setWorkshopArtifactEmergency({
      environment: 'preview',
      active: true,
      exactRuleId: 'managed-2',
      apply: true,
    }, deps)).toThrow('another Firewall rule');
    expect(deps.publish).not.toHaveBeenCalled();
  });
});
