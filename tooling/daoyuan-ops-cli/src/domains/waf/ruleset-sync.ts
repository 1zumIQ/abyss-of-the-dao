import { driftOutcome } from '@daoyuan/cli/operation';
import { requireCloudflareZoneId } from '@daoyuan/cli/target';
import { cloudflareWafChangeCounts, createCloudflareWafSyncDependencies, syncCloudflareWafPhases } from '@daoyuan/cloudflare-waf/sync';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import type { CapabilityContext, eachRuleset } from '../../kernel/operation';
import { step } from '../../kernel/step';

type RulesetContext = CapabilityContext<ReturnType<typeof eachRuleset>>;

/** The Cloudflare WAF client for the requested zone, authenticated for the ruleset's App. */
export function wafClient(zoneId: string | undefined, context: RulesetContext) {
  return {
    ...createCloudflareWafSyncDependencies(requireCloudflareZoneId(zoneId, context.environment), context.subject.packageFilter),
    log: (message: string) => context.log.info(message),
  };
}

/** Plans, or with `apply` writes and reads back, one declared ruleset. */
export const syncRuleset = Effect.fn('ops-cli.waf.sync-ruleset')(function* (
  input: Readonly<{ zoneId?: string; apply: boolean; check: boolean }>,
  context: RulesetContext,
) {
  const dependencies = wafClient(input.zoneId, context);
  const ruleset = yield* awaitPort(context.subject.ruleset.load());
  const summary = yield* step(context, input.apply ? 'apply-rules' : 'plan-rules', portStep(() => (
    syncCloudflareWafPhases(input.apply, dependencies, ruleset)
  )));
  return { ...driftOutcome(summary.label, cloudflareWafChangeCounts(summary), input.check), data: summary };
});
