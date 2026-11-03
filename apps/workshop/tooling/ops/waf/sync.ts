import { driftOutcome, type OperationContext } from '@daoyuan/cli/operation';
import { requireCloudflareZoneId } from '@daoyuan/cli/target';

import { syncArtifactFirewall, workshopWafDependencies } from '../../firewall/sync-artifact-firewall';

/** The Workshop WAF client for the requested zone, logging through the operation. */
export function workshopWafClient(zoneId: string | undefined, context: OperationContext) {
  return workshopWafDependencies(requireCloudflareZoneId(zoneId, context.environment), context.log.info);
}

/** Plans, or with `apply` writes and reads back, the Workshop artifact WAF scope. */
export async function syncWorkshopWafScope(
  input: Readonly<{ zoneId?: string; apply: boolean; check: boolean }>,
  context: OperationContext,
) {
  const dependencies = workshopWafClient(input.zoneId, context);
  const { summary, changes } = await context.steps.run(input.apply ? 'apply-rules' : 'plan-rules', () => (
    syncArtifactFirewall(input.apply, dependencies)
  ));
  return { ...driftOutcome(summary.label, changes, input.check), data: summary };
}
