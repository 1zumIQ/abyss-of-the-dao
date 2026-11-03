import { blocked, type OperationContext, type OperationResult } from '@daoyuan/cli/operation';
import { resolveCloudflareZoneId } from '@daoyuan/cli/target';
import {
  createCloudflareWafSyncDependencies,
  cloudflareWafSyncOutcome,
  syncCloudflareWafPhases,
  type CloudflareWafSyncSummary,
} from '@daoyuan/cloudflare-waf/sync';

import { applauseCloudflareWafScope } from '../../applause/sync-applause-firewall';
import { siteCloudflareWafScope, WIKI_PACKAGE_FILTER } from '../../firewall/sync-site-firewall';

const scopes = { site: siteCloudflareWafScope, applause: applauseCloudflareWafScope } as const;

/** Plans, or with `apply` writes and reads back, one Wiki WAF scope. */
export async function syncWikiWafScope(
  input: Readonly<{ scope: keyof typeof scopes; zoneId?: string; apply: boolean; check: boolean }>,
  context: OperationContext,
): Promise<OperationResult<CloudflareWafSyncSummary>> {
  const zoneId = resolveCloudflareZoneId(input.zoneId, context.environment);
  if (!zoneId) throw blocked('Cloudflare WAF requires --zone-id or CLOUDFLARE_ZONE_ID', { missing: ['CLOUDFLARE_ZONE_ID'] });
  const summary = await context.steps.run(input.apply ? 'apply-rules' : 'plan-rules', () => syncCloudflareWafPhases(
    input.apply,
    { ...createCloudflareWafSyncDependencies(zoneId, WIKI_PACKAGE_FILTER), log: context.log.info },
    scopes[input.scope],
  ));
  return { ...cloudflareWafSyncOutcome(summary, input.check), data: summary };
}
