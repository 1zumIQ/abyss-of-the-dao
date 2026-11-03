import { driftOutcome } from '@daoyuan/cli/operation';
import { requireCloudflareZoneId } from '@daoyuan/cli/target';
import { cloudflareWafChangeCounts, createCloudflareWafSyncDependencies, syncCloudflareWafPhases } from '@daoyuan/cloudflare-waf/sync';

import type { CapabilityContext, eachRuleset } from '../../kernel/operation';

type RulesetContext = CapabilityContext<ReturnType<typeof eachRuleset>>;

/** The Cloudflare WAF client for the requested zone, authenticated for the ruleset's App. */
export function wafClient(zoneId: string | undefined, context: RulesetContext) {
  return {
    ...createCloudflareWafSyncDependencies(requireCloudflareZoneId(zoneId, context.environment), context.subject.packageFilter),
    log: (message: string) => context.log.info(message),
  };
}

/** Plans, or with `apply` writes and reads back, one declared ruleset. */
export async function syncRuleset(
  input: Readonly<{ zoneId?: string; apply: boolean; check: boolean }>,
  context: RulesetContext,
) {
  const dependencies = wafClient(input.zoneId, context);
  const ruleset = await context.subject.ruleset.load();
  const summary = await context.steps.run(input.apply ? 'apply-rules' : 'plan-rules', () => (
    syncCloudflareWafPhases(input.apply, dependencies, ruleset)
  ));
  return { ...driftOutcome(summary.label, cloudflareWafChangeCounts(summary), input.check), data: summary };
}
