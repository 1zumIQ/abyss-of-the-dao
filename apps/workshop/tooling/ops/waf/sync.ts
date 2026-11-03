import { driftOutcome, type OperationContext, type OperationResult } from '@daoyuan/cli/operation';
import { requireCloudflareZoneId } from '@daoyuan/cli/target';
import {
  cloudflareWafChangeCounts,
  createCloudflareWafSyncDependencies,
  syncCloudflareWafPhases,
  type CloudflareWafSyncSummary,
} from '@daoyuan/cloudflare-waf/sync';

import { artifactCloudflareWafScope, WORKSHOP_PACKAGE_FILTER } from '../../firewall/sync-artifact-firewall';

/** The Workshop WAF client for the requested zone, logging through the operation. */
export function workshopWafDependencies(zoneId: string | undefined, context: OperationContext) {
  const zone = requireCloudflareZoneId(zoneId, context.environment);
  return { ...createCloudflareWafSyncDependencies(zone, WORKSHOP_PACKAGE_FILTER), log: context.log.info };
}

/** Plans, or with `apply` writes and reads back, the Workshop artifact WAF scope. */
export async function syncWorkshopWafScope(
  input: Readonly<{ zoneId?: string; apply: boolean; check: boolean }>,
  context: OperationContext,
): Promise<OperationResult<CloudflareWafSyncSummary>> {
  const dependencies = workshopWafDependencies(input.zoneId, context);
  const summary = await context.steps.run(input.apply ? 'apply-rules' : 'plan-rules', () => (
    syncCloudflareWafPhases(input.apply, dependencies, artifactCloudflareWafScope)
  ));
  return { ...driftOutcome(summary.label, cloudflareWafChangeCounts(summary), input.check), data: summary };
}
