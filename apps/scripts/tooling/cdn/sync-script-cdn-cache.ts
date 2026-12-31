import { CLOUDFLARE_WAF_PHASES, createCloudflareWafPlanner } from '@daoyuan/cloudflare-waf/rules';
import {
  syncCloudflareWafPhases,
  type CloudflareWafSyncChange,
  type CloudflareWafSyncDependencies,
} from '@daoyuan/cloudflare-waf/sync';
import { createScriptCdnCacheRules } from './script-cdn-cache-rules';
import { createScriptCdnRegionRules } from './script-cdn-region-rules';

/** Rule refs by plan outcome; `drift` means the zone differs from the repository contract before any write. */
export type ScriptCdnCacheSyncSummary = Readonly<{
  assetOrigin: string;
  /** Whether the zone had a Cache Rules ruleset before any write. */
  rulesetExists: boolean;
  reuse: readonly string[];
  update: readonly string[];
  add: readonly string[];
  drift: boolean;
  applied: boolean;
  verified: boolean;
}>;

/** Cache Rules are planned, written and read back before the response header rules are read. */
const PHASES = [
  { phase: CLOUDFLARE_WAF_PHASES.cacheSettings, label: 'Scripts CDN Cache Rules' },
  { phase: CLOUDFLARE_WAF_PHASES.responseHeadersTransform, label: 'Scripts CDN response headers' },
] as const;

export async function syncScriptCdnCacheRules(
  apply: boolean,
  assetOrigin: string,
  dependencies: CloudflareWafSyncDependencies,
): Promise<ScriptCdnCacheSyncSummary> {
  const rules = [
    ...createScriptCdnCacheRules(assetOrigin),
    ...createScriptCdnRegionRules(new URL(assetOrigin).hostname),
  ];
  const toolkit = createCloudflareWafPlanner(rules, new Set());
  let rulesetExists: boolean | undefined;
  const changes: CloudflareWafSyncChange[] = [];
  for (const { phase, label } of PHASES) {
    const summary = await syncCloudflareWafPhases(apply, {
      ...dependencies,
      async readPhase(name) {
        const ruleset = await dependencies.readPhase(name);
        // The first read is the Cache Rules plan's.
        rulesetExists ??= ruleset !== null;
        return ruleset;
      },
    }, { label, phases: [phase], toolkit });
    changes.push(...summary.changes);
  }
  const refs = (kind: CloudflareWafSyncChange['kind']) => (
    changes.filter((change) => change.kind === kind).map(({ ref }) => ref)
  );
  const changed = new Set(changes.map(({ ref }) => ref));
  return {
    assetOrigin,
    rulesetExists: rulesetExists ?? false,
    reuse: rules.filter(({ ref }) => !changed.has(ref)).map(({ ref }) => ref),
    update: refs('update'),
    add: refs('add'),
    drift: changed.size > 0,
    applied: apply && changed.size > 0,
    // An apply that returns has read back what it wrote, or found nothing to write.
    verified: apply,
  };
}
