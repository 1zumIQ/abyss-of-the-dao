import { blocked, type OperationContext } from '@daoyuan/cli/operation';
import { resolveCloudflareZoneId } from '@daoyuan/cli/target';
import { createCloudflareWafSyncDependencies } from '@daoyuan/cloudflare-waf/sync';

import { WORKSHOP_PACKAGE_FILTER } from '../../firewall/sync-artifact-firewall';

export function workshopWafDependencies(zoneId: string | undefined, context: OperationContext) {
  const zone = resolveCloudflareZoneId(zoneId, context.environment);
  if (!zone) throw blocked('Cloudflare WAF requires --zone-id or CLOUDFLARE_ZONE_ID', { missing: ['CLOUDFLARE_ZONE_ID'] });
  return { ...createCloudflareWafSyncDependencies(zone, WORKSHOP_PACKAGE_FILTER), log: context.log.info };
}
