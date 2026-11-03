import { CLOUDFLARE_WAF_PHASES } from '@daoyuan/cloudflare-waf/rules';
import {
  cloudflareWafChangeCounts,
  createCloudflareWafSyncDependencies,
  syncCloudflareWafPhases,
  type CloudflareWafSyncOptions,
} from '@daoyuan/cloudflare-waf/sync';

import { cloudflareWafToolkit } from './cloudflare-waf-rules';

const WORKSHOP_PACKAGE_FILTER = '@daoyuan/workshop';

const artifactCloudflareWafScope: CloudflareWafSyncOptions = {
  label: 'Workshop artifact Cloudflare WAF',
  phases: [CLOUDFLARE_WAF_PHASES.custom, CLOUDFLARE_WAF_PHASES.ratelimit],
  toolkit: cloudflareWafToolkit,
};

export type WorkshopWafDependencies = ReturnType<typeof workshopWafDependencies>;

/** The Workshop WAF client for one zone. */
export function workshopWafDependencies(zoneId: string, log: (message: string) => void) {
  return { ...createCloudflareWafSyncDependencies(zoneId, WORKSHOP_PACKAGE_FILTER), log };
}

/** Plans, or with `apply` writes and reads back, the artifact WAF scope. */
export async function syncArtifactFirewall(apply: boolean, dependencies: WorkshopWafDependencies) {
  const summary = await syncCloudflareWafPhases(apply, dependencies, artifactCloudflareWafScope);
  return { summary, changes: cloudflareWafChangeCounts(summary) };
}
