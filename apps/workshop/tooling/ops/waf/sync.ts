import type { OperationContext, OperationResult } from '@daoyuan/cli/operation';
import {
  cloudflareWafSyncOutcome,
  syncCloudflareWafPhases,
  type CloudflareWafSyncSummary,
} from '@daoyuan/cloudflare-waf/sync';

import { artifactCloudflareWafScope } from '../../firewall/sync-artifact-firewall';
import { workshopWafDependencies } from './zone';

/** Plans, or with `apply` writes and reads back, the Workshop artifact WAF scope. */
export async function syncWorkshopWafScope(
  input: Readonly<{ zoneId?: string; apply: boolean; check: boolean }>,
  context: OperationContext,
): Promise<OperationResult<CloudflareWafSyncSummary>> {
  const dependencies = workshopWafDependencies(input.zoneId, context);
  const summary = await context.steps.run(input.apply ? 'apply-rules' : 'plan-rules', () => (
    syncCloudflareWafPhases(input.apply, dependencies, artifactCloudflareWafScope)
  ));
  return { ...cloudflareWafSyncOutcome(summary, input.check), data: summary };
}
