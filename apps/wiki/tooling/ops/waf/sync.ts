import { driftOutcome, type OperationContext } from '@daoyuan/cli/operation';
import { requireCloudflareZoneId } from '@daoyuan/cli/target';

import { syncWikiFirewall, type WikiWafScope } from '../../firewall/sync-wiki-firewall';

/** Plans, or with `apply` writes and reads back, one Wiki WAF scope. */
export async function syncWikiWafScope(
  input: Readonly<{ scope: WikiWafScope; zoneId?: string; apply: boolean; check: boolean }>,
  context: OperationContext,
) {
  const zoneId = requireCloudflareZoneId(input.zoneId, context.environment);
  const { summary, changes } = await context.steps.run(input.apply ? 'apply-rules' : 'plan-rules', () => (
    syncWikiFirewall(input.scope, input.apply, zoneId, context.log.info)
  ));
  return { ...driftOutcome(summary.label, changes, input.check), data: summary };
}
