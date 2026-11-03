import {
  CLOUDFLARE_WAF_PHASES,
  type CloudflareWafDesiredRule,
  type CloudflareWafRuleset,
} from '@daoyuan/cloudflare-waf/rules';
import type { CloudflareWafSyncDependencies } from '@daoyuan/cloudflare-waf/sync';
import { rawFirewallFingerprint } from '@daoyuan/cloudflare-waf/fingerprint';

import {
  CLOUDFLARE_WAF_EMERGENCY_RULE_REF,
  cloudflareWafPreservationFingerprint,
  cloudflareWafRuleFingerprint,
  decodeManagedCloudflareWafRule,
  desiredCloudflareWafEmergencyRule,
} from './cloudflare-waf-rules';

type ArtifactEnvironment = keyof typeof CLOUDFLARE_WAF_EMERGENCY_RULE_REF;

export type CloudflareWafEmergencyDependencies = Pick<
  CloudflareWafSyncDependencies,
  'readPhase' | 'updateRule' | 'log'
>;

function assertOnlyCloudflareEmergencyChanged(
  before: CloudflareWafRuleset,
  after: CloudflareWafRuleset,
  ref: string,
  desired: CloudflareWafDesiredRule,
): void {
  if (
    cloudflareWafPreservationFingerprint(before.rules)
    !== cloudflareWafPreservationFingerprint(after.rules)
    || after.rules.length !== before.rules.length
  ) {
    throw new Error('Emergency update changed unrelated Cloudflare WAF state');
  }
  before.rules.forEach((current, index) => {
    const next = after.rules[index];
    if (!current.id || next?.id !== current.id) {
      throw new Error('Emergency update changed Cloudflare WAF rule priority');
    }
    if (current.ref === ref) {
      const readback = decodeManagedCloudflareWafRule(
        CLOUDFLARE_WAF_PHASES.custom,
        next,
        ref,
      );
      if (
        cloudflareWafRuleFingerprint(readback)
        !== cloudflareWafRuleFingerprint(desired)
      ) {
        throw new Error('Emergency rule readback does not match the target state');
      }
    } else if (
      rawFirewallFingerprint(next) !== rawFirewallFingerprint(current)
    ) {
      throw new Error('Emergency update changed another Cloudflare WAF rule');
    }
  });
}

export type WorkshopArtifactEmergencySummary = Readonly<{
  ref: string;
  previousActive: boolean;
  requestedActive: boolean;
  /** True only when the rule was written and read back. */
  changed: boolean;
}>;

export async function setWorkshopArtifactCloudflareEmergency(
  input: Readonly<{
    environment: ArtifactEnvironment;
    active: boolean;
    apply: boolean;
  }>,
  dependencies: CloudflareWafEmergencyDependencies,
): Promise<WorkshopArtifactEmergencySummary> {
  const ref = CLOUDFLARE_WAF_EMERGENCY_RULE_REF[input.environment];
  const ruleset = await dependencies.readPhase(CLOUDFLARE_WAF_PHASES.custom);
  if (!ruleset) {
    throw new Error('Cloudflare WAF custom phase ruleset is missing');
  }
  const matches = ruleset.rules.filter((rule) => rule.ref === ref);
  if (matches.length !== 1) {
    throw new Error(
      `Expected exactly one ${input.environment} Cloudflare emergency rule`,
    );
  }
  const state = matches[0]!;
  if (!state.id) {
    throw new Error('Cloudflare emergency WAF rule is missing its ID');
  }
  const current = decodeManagedCloudflareWafRule(
    CLOUDFLARE_WAF_PHASES.custom,
    state,
    ref,
  );
  const desired = desiredCloudflareWafEmergencyRule(
    input.environment,
    input.active,
  );
  if (
    cloudflareWafRuleFingerprint(current)
    !== cloudflareWafRuleFingerprint({ ...desired, enabled: current.enabled })
  ) {
    throw new Error('Emergency Cloudflare WAF rule structure has drifted');
  }
  dependencies.log(
    `Workshop artifact ${input.environment} emergency stop: `
      + `${current.enabled ? 'active' : 'inactive'} -> `
      + `${input.active ? 'active' : 'inactive'} (${ref})`,
  );
  const summary = { ref, previousActive: current.enabled, requestedActive: input.active, changed: false };
  if (!input.apply) {
    dependencies.log(
      'Dry run only. --apply requires separate remote-write authorization.',
    );
    return summary;
  }
  if (current.enabled === input.active) {
    dependencies.log('Emergency rule already has the requested state.');
    return summary;
  }

  await dependencies.updateRule(ruleset.id, state.id, desired);
  const readback = await dependencies.readPhase(CLOUDFLARE_WAF_PHASES.custom);
  if (!readback) {
    throw new Error(
      'Cloudflare WAF custom phase readback is missing after emergency update',
    );
  }
  assertOnlyCloudflareEmergencyChanged(ruleset, readback, ref, desired);
  dependencies.log('Emergency Cloudflare WAF state was applied and verified.');
  return { ...summary, changed: true };
}
