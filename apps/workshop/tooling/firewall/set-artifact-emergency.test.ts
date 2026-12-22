import { describe, expect, it, vi, type Mock } from 'vitest';

import type { WafEmergencyDependencies } from '@daoyuan/app-manifest/provisions';
import {
  CLOUDFLARE_WAF_PHASES,
  cloudflareWafRuleInput,
  type CloudflareWafRuleState,
  type CloudflareWafRuleset,
} from '@daoyuan/cloudflare-waf/rules';

import {
  CLOUDFLARE_WAF_EMERGENCY_RULE_REF,
  cloudflareWafToolkit,
} from './cloudflare-waf-rules';
import {
  setWorkshopArtifactCloudflareEmergency,
} from './set-artifact-emergency';

function convergedCloudflareRules(): CloudflareWafRuleState[] {
  return cloudflareWafToolkit.planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, []).add
    .map((rule) => ({ id: `cf-${rule.ref}`, ...cloudflareWafRuleInput(rule) }));
}

function cloudflareRuleset(
  value: CloudflareWafRuleState[],
): CloudflareWafRuleset {
  return { id: 'ruleset-custom', rules: value };
}

function cloudflareDependencies(
  readQueue: Array<CloudflareWafRuleset | null>,
): WafEmergencyDependencies & {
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

// This operator CLI reports through plain errors and log lines (no codes), so the tests
// pin the phrase that names each outcome or refusal.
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
      CLOUDFLARE_WAF_EMERGENCY_RULE_REF.preview,
    ));
    expect(deps.updateRule).not.toHaveBeenCalled();
  });

  it('enables only the Preview emergency stop and verifies the readback', async () => {
    const after = convergedCloudflareRules().map((rule) => (
      rule.ref === CLOUDFLARE_WAF_EMERGENCY_RULE_REF.preview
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
        ref: CLOUDFLARE_WAF_EMERGENCY_RULE_REF.preview,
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
      rule.ref === CLOUDFLARE_WAF_EMERGENCY_RULE_REF.preview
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
      if (rule.ref === CLOUDFLARE_WAF_EMERGENCY_RULE_REF.preview) {
        return { ...rule, enabled: true };
      }
      if (rule.ref === 'daoyuan_workshop_artifact_method_deny') {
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
