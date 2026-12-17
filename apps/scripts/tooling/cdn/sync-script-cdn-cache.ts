import {
  assertCloudflareRulesSucceeded,
  cloudflareRulesResponseSchema,
  createCloudflareWafPlanner,
  CLOUDFLARE_WAF_PHASES,
  readCloudflareRuleset,
  type CloudflareWafRuleset,
  type CloudflareRulesResponse,
} from '@daoyuan/cloudflare-waf/rules';
import { stableSerialize } from '@daoyuan/cloudflare-waf/fingerprint';
import { syncCloudflareWafPhases, type CloudflareWafSyncDependencies } from '@daoyuan/cloudflare-waf/sync';
import { createCloudflareWafClient } from '@daoyuan/cloudflare-waf/waf-client';
import { createScriptCdnRegionRules } from './script-cdn-region-rules';
import {
  createScriptCdnCacheRules,
  planScriptCdnCacheRules,
  scriptCdnCacheRuleInput,
  type ScriptCdnCacheRule,
} from './script-cdn-cache-rules';
import { readWranglerAuthToken } from './script-cloudflare-auth';

const CACHE_RULES_PHASE = 'http_request_cache_settings';
const CLOUDFLARE_API_ORIGIN = 'https://api.cloudflare.com/client/v4';

export type ScriptCdnCacheSyncDependencies = Readonly<{
  transforms: CloudflareWafSyncDependencies;
  readRuleset(): Promise<CloudflareWafRuleset | null>;
  createRuleset(rules: readonly ScriptCdnCacheRule[]): Promise<void>;
  addRule(rulesetId: string, rule: ScriptCdnCacheRule): Promise<void>;
  updateRule(rulesetId: string, ruleId: string, rule: ScriptCdnCacheRule): Promise<void>;
  log(message: string): void;
}>;

/** Rule refs by plan outcome; `drift` means the zone differs from the repository contract before any write. */
export type ScriptCdnCacheSyncSummary = Readonly<{
  assetOrigin: string;
  rulesetExists: boolean;
  reuse: readonly string[];
  update: readonly string[];
  add: readonly string[];
  drift: boolean;
  applied: boolean;
  verified: boolean;
}>;

export async function syncScriptCdnCacheRules(
  apply: boolean,
  assetOrigin: string,
  dependencies: ScriptCdnCacheSyncDependencies,
): Promise<ScriptCdnCacheSyncSummary> {
  const cache = await syncCacheRules(apply, assetOrigin, dependencies);
  const desired = createScriptCdnRegionRules(new URL(assetOrigin).hostname);
  const transforms = await syncCloudflareWafPhases(apply, dependencies.transforms, {
    label: 'Scripts CDN response headers',
    phases: [CLOUDFLARE_WAF_PHASES.responseHeadersTransform],
    toolkit: createCloudflareWafPlanner(desired, new Set()),
  });
  const changed = new Set(transforms.changes.map(({ ref }) => ref));
  return {
    ...cache,
    add: [...cache.add, ...transforms.changes.filter(({ kind }) => kind === 'add').map(({ ref }) => ref)],
    update: [...cache.update, ...transforms.changes.filter(({ kind }) => kind === 'update').map(({ ref }) => ref)],
    reuse: [...cache.reuse, ...desired.filter(({ ref }) => !changed.has(ref)).map(({ ref }) => ref)],
    drift: cache.drift || changed.size > 0,
    applied: cache.applied || transforms.applied,
  };
}

async function syncCacheRules(
  apply: boolean, assetOrigin: string, dependencies: ScriptCdnCacheSyncDependencies,
): Promise<ScriptCdnCacheSyncSummary> {
  const desiredRules = createScriptCdnCacheRules(assetOrigin);
  const initial = await dependencies.readRuleset();
  const plan = planScriptCdnCacheRules(initial?.rules ?? [], desiredRules);
  dependencies.log(
    `Scripts CDN Cache Rules: ${plan.reuse.length} reusable, `
      + `${plan.update.length} to update, ${plan.add.length} to add`,
  );
  for (const item of plan.update) dependencies.log(`  ~ ${item.desired.ref}`);
  for (const rule of plan.add) dependencies.log(`  + ${rule.ref}`);
  const drift = plan.add.length > 0 || plan.update.length > 0;
  const summary = (applied: boolean, verified: boolean): ScriptCdnCacheSyncSummary => ({
    assetOrigin,
    rulesetExists: initial !== null,
    reuse: plan.reuse.map((item) => item.ref),
    update: plan.update.map((item) => item.desired.ref),
    add: plan.add.map((rule) => rule.ref),
    drift,
    applied,
    verified,
  });

  if (!apply) {
    dependencies.log('Dry run only. --apply requires separate remote-write authorization.');
    return summary(false, false);
  }
  if (!drift) {
    dependencies.log('Cloudflare Cache Rules already match the repository contract.');
    return summary(false, true);
  }

  if (!initial) {
    await dependencies.createRuleset(desiredRules);
  } else {
    for (const item of plan.update) {
      await dependencies.updateRule(initial.id, item.id, item.desired);
    }
    for (const rule of plan.add) {
      await dependencies.addRule(initial.id, rule);
    }
  }

  const readback = await dependencies.readRuleset();
  if (!readback) {
    throw new Error('Cloudflare Cache Rules readback is missing after synchronization');
  }
  const managed = new Set(desiredRules.map(({ ref }) => ref));
  const unmanaged = (ruleset: CloudflareWafRuleset | null) =>
    stableSerialize((ruleset?.rules ?? []).filter(({ ref }) => !ref || !managed.has(ref)));
  if (unmanaged(readback) !== unmanaged(initial)) {
    throw new Error('Scripts CDN cache synchronization changed an unmanaged rule');
  }
  const readbackPlan = planScriptCdnCacheRules(readback.rules, desiredRules);
  if (readbackPlan.add.length > 0 || readbackPlan.update.length > 0) {
    throw new Error('Cloudflare Cache Rules readback does not match the repository contract');
  }
  dependencies.log('Applied and verified Scripts CDN Cache Rules.');
  return summary(true, true);
}

export function createCloudflareDependencies(
  zoneId: string,
  options: Readonly<{ token?: Promise<string>; log?: (message: string) => void }> = {},
): ScriptCdnCacheSyncDependencies {
  const token = options.token ?? readWranglerAuthToken();
  const entrypointPath = `/zones/${zoneId}/rulesets/phases/${CACHE_RULES_PHASE}/entrypoint`;

  const log = options.log ?? ((message: string) => console.log(message));
  return {
    transforms: { ...createCloudflareWafClient(zoneId, { packageFilter: '@daoyuan/scripts', token }), log },
    async readRuleset() {
      const response = await cloudflareRequest(token, entrypointPath, { method: 'GET' });
      if (response.status === 404) return null;
      return readCloudflareRuleset(response.body, 'Cloudflare Cache Rules');
    },
    async createRuleset(rules) {
      const response = await cloudflareRequest(token, entrypointPath, {
        method: 'PUT',
        body: JSON.stringify({
          rules: rules.map(scriptCdnCacheRuleInput),
        }),
      });
      assertCloudflareRulesSucceeded(response.body, 'Cloudflare Cache Rules');
    },
    async addRule(rulesetId, rule) {
      const response = await cloudflareRequest(
        token,
        `/zones/${zoneId}/rulesets/${rulesetId}/rules`,
        {
          method: 'POST',
          body: JSON.stringify(scriptCdnCacheRuleInput(rule)),
        },
      );
      assertCloudflareRulesSucceeded(response.body, 'Cloudflare Cache Rules');
    },
    async updateRule(rulesetId, ruleId, rule) {
      const response = await cloudflareRequest(
        token,
        `/zones/${zoneId}/rulesets/${rulesetId}/rules/${ruleId}`,
        {
          method: 'PATCH',
          body: JSON.stringify(scriptCdnCacheRuleInput(rule)),
        },
      );
      assertCloudflareRulesSucceeded(response.body, 'Cloudflare Cache Rules');
    },
    log,
  };
}

async function cloudflareRequest(
  token: Promise<string>,
  pathname: string,
  init: RequestInit,
): Promise<{ status: number; body: CloudflareRulesResponse }> {
  const response = await fetch(`${CLOUDFLARE_API_ORIGIN}${pathname}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${await token}`,
      'Content-Type': 'application/json',
    },
  });
  const source = await response.text();
  let body: CloudflareRulesResponse;
  try {
    body = cloudflareRulesResponseSchema.parse(JSON.parse(source));
  } catch (error) {
    throw new Error(
      `Cloudflare Cache Rules returned unreadable JSON (${response.status})`,
      { cause: error },
    );
  }
  if (!response.ok && response.status !== 404) {
    assertCloudflareRulesSucceeded(body, 'Cloudflare Cache Rules');
    throw new Error(`Cloudflare Cache Rules request failed (${response.status})`);
  }
  return { status: response.status, body };
}
