import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

import { parseCliOptions } from '@daoyuan/cli/parse';
import { CLOUDFLARE_WAF_PHASES } from '@daoyuan/cloudflare-waf/rules';
import {
  createCloudflareWafSyncDependencies,
  syncCloudflareWafPhases,
  type CloudflareWafSyncDependencies,
  type CloudflareWafSyncOptions,
  type CloudflareWafSyncSummary,
} from '@daoyuan/cloudflare-waf/sync';
import {
  cloudflareWafToolkit,
} from './cloudflare-waf-rules';

export const WIKI_PACKAGE_FILTER = '@daoyuan/wiki';

export const siteCloudflareWafScope: CloudflareWafSyncOptions = {
  label: 'Site Cloudflare WAF',
  phases: [CLOUDFLARE_WAF_PHASES.redirect],
  toolkit: cloudflareWafToolkit,
};

export async function runSiteFirewallSync(
  apply: boolean,
  zoneId: string,
  dependencies?: CloudflareWafSyncDependencies,
): Promise<CloudflareWafSyncSummary> {
  const trimmed = zoneId.trim();
  if (!trimmed) {
    throw new Error(
      'Cloudflare WAF sync requires --zone-id or CLOUDFLARE_ZONE_ID',
    );
  }
  return syncCloudflareWafPhases(
    apply,
    dependencies ?? createCloudflareWafSyncDependencies(trimmed, WIKI_PACKAGE_FILTER),
    siteCloudflareWafScope,
  );
}

async function main(): Promise<void> {
  const options = parseCliOptions({
    name: 'sync:site:waf',
    args: process.argv.slice(2),
    options: ['--apply', '--zone-id <zoneId>'],
    unknownError: 'Usage: pnpm sync:site:waf [--apply] [--zone-id <zone-id>]',
  });
  const zoneId = typeof options.zoneId === 'string' && options.zoneId.length > 0
    ? options.zoneId
    : process.env.CLOUDFLARE_ZONE_ID ?? '';
  await runSiteFirewallSync(options.apply === true, zoneId);
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
