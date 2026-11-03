import {
  cloudflareWafChangeCounts,
  createCloudflareWafSyncDependencies,
  syncCloudflareWafPhases,
} from '@daoyuan/cloudflare-waf/sync';

import { applauseCloudflareWafScope } from '../applause/cloudflare-waf-rules';
import { siteCloudflareWafScope, WIKI_PACKAGE_FILTER } from './sync-site-firewall';

const scopes = { site: siteCloudflareWafScope, applause: applauseCloudflareWafScope } as const;

export type WikiWafScope = keyof typeof scopes;

/** Plans, or with `apply` writes and reads back, one Wiki WAF scope in `zoneId`. */
export async function syncWikiFirewall(
  scope: WikiWafScope,
  apply: boolean,
  zoneId: string,
  log: (message: string) => void,
) {
  const dependencies = { ...createCloudflareWafSyncDependencies(zoneId, WIKI_PACKAGE_FILTER), log };
  const summary = await syncCloudflareWafPhases(apply, dependencies, scopes[scope]);
  return { summary, changes: cloudflareWafChangeCounts(summary) };
}
