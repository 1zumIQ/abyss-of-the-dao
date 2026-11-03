import { driftOutcome, type OperationContext, type OperationResult } from '@daoyuan/cli/operation';
import { requireCloudflareZoneId } from '@daoyuan/cli/target';
import {
  cloudflareWafChangeCounts,
  createCloudflareWafSyncDependencies,
  syncCloudflareWafPhases,
  type CloudflareWafSyncOptions,
  type CloudflareWafSyncSummary,
} from '@daoyuan/cloudflare-waf/sync';
import { CLOUDFLARE_WAF_PHASES } from '@daoyuan/cloudflare-waf/rules';

import { cloudflareWafToolkit } from '../../firewall/cloudflare-waf-rules';

const WORKSHOP_PACKAGE_FILTER = '@daoyuan/workshop';

const artifactCloudflareWafScope: CloudflareWafSyncOptions = {
  label: 'Workshop artifact Cloudflare WAF',
  phases: [CLOUDFLARE_WAF_PHASES.custom, CLOUDFLARE_WAF_PHASES.ratelimit],
  toolkit: cloudflareWafToolkit,
};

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
