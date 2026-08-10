import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

import { parseCliOptions } from '@daoyuan/cli/parse';

import {
  createCloudflareWafClient,
  type CloudflareWafClient,
} from '../applause/cloudflare-waf-client';
import {
  CLOUDFLARE_WAF_PHASES,
  cloudflareWafPreservationFingerprint,
  createCloudflareWafRules,
  planCloudflareWafRules,
  type CloudflareWafPhase,
  type CloudflareWafRulePlan,
} from './cloudflare-waf-rules';

export type SiteFirewallSyncDependencies = CloudflareWafClient & {
  log(message: string): void;
};

export function createSiteFirewallSyncDependencies(
  zoneId: string,
): SiteFirewallSyncDependencies {
  return {
    ...createCloudflareWafClient(zoneId),
    log: (message) => console.log(message),
  };
}

// Cloudflare has no draft/publish lifecycle: changes converge in place, so the
// safety net is the managed-ref identity, the unmanaged-rule preservation
// fingerprint (which keeps applause and workshop rules intact), and a full
// managed-set readback after applying.
export async function syncSiteCloudflareWaf(
  apply: boolean,
  dependencies: SiteFirewallSyncDependencies,
): Promise<void> {
  const phase: CloudflareWafPhase = CLOUDFLARE_WAF_PHASES.custom;
  const desired = createCloudflareWafRules();
  const ruleset = await dependencies.readPhase(phase);
  const plan: CloudflareWafRulePlan = planCloudflareWafRules(
    phase,
    ruleset?.rules ?? [],
    desired,
  );
  dependencies.log(
    `Site Cloudflare WAF: ${plan.reuse.length} reusable, `
      + `${plan.update.length} to update, ${plan.add.length} to add`,
  );
  for (const item of plan.update) {
    dependencies.log(`  ~ ${item.desired.ref} (${item.id})`);
  }
  for (const rule of plan.add) dependencies.log(`  + ${rule.ref}`);
  if (!apply) {
    dependencies.log(
      'Dry run only. --apply requires separate remote-write authorization.',
    );
    return;
  }
  if (plan.add.length === 0 && plan.update.length === 0) {
    dependencies.log('Cloudflare WAF already matches the repository contract.');
    return;
  }

  if (!ruleset) {
    await dependencies.createPhase(phase, plan.add);
  } else {
    for (const item of plan.update) {
      await dependencies.updateRule(ruleset.id, item.id, item.desired);
    }
    for (const rule of plan.add) {
      await dependencies.addRule(ruleset.id, rule);
    }
  }

  const readback = await dependencies.readPhase(phase);
  if (!readback) {
    throw new Error(
      'Cloudflare WAF phase readback is missing after synchronization',
    );
  }
  if (
    cloudflareWafPreservationFingerprint(readback.rules)
    !== cloudflareWafPreservationFingerprint(ruleset?.rules ?? [])
  ) {
    throw new Error('Cloudflare WAF synchronization changed an unmanaged rule');
  }
  const readbackPlan = planCloudflareWafRules(phase, readback.rules, desired);
  if (readbackPlan.add.length > 0 || readbackPlan.update.length > 0) {
    throw new Error('Cloudflare WAF readback does not match the repository contract');
  }
  dependencies.log('Applied and verified the site Cloudflare WAF rule.');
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
  const trimmed = zoneId.trim();
  if (!trimmed) {
    throw new Error(
      'Cloudflare WAF sync requires --zone-id or CLOUDFLARE_ZONE_ID',
    );
  }
  await syncSiteCloudflareWaf(
    options.apply === true,
    createSiteFirewallSyncDependencies(trimmed),
  );
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
