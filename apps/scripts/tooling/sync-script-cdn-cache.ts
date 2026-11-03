import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseCliOptions } from '@daoyuan/cli/parse';
import {
  DEFAULT_SCRIPT_CDN_ORIGIN,
} from './build-script-assets';
import { loadScriptsToolingEnv } from './load-env';
import {
  assertCloudflareCacheRulesResponse,
  createScriptCdnCacheRules,
  decodeCloudflareCacheRulesResponse,
  decodeCloudflareCacheRulesetResponse,
  planScriptCdnCacheRules,
  scriptCdnCacheRuleInput,
  type ScriptCdnCacheRule,
  type ScriptCdnCacheRuleset,
  type CloudflareCacheRulesResponse,
} from './script-cdn-cache-rules';
import { readWranglerAuthToken } from './script-cloudflare-auth';

const CACHE_RULES_PHASE = 'http_request_cache_settings';
const CLOUDFLARE_API_ORIGIN = 'https://api.cloudflare.com/client/v4';

export type ScriptCdnCacheSyncDependencies = Readonly<{
  readRuleset(): Promise<ScriptCdnCacheRuleset | null>;
  createRuleset(rules: readonly ScriptCdnCacheRule[]): Promise<void>;
  addRule(rulesetId: string, rule: ScriptCdnCacheRule): Promise<void>;
  updateRule(rulesetId: string, ruleId: string, rule: ScriptCdnCacheRule): Promise<void>;
  log(message: string): void;
}>;

type SyncArgs = Readonly<{
  apply: boolean;
  assetOrigin: string;
  zoneId: string;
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
  const readbackPlan = planScriptCdnCacheRules(readback.rules, desiredRules);
  if (readbackPlan.add.length > 0 || readbackPlan.update.length > 0) {
    throw new Error('Cloudflare Cache Rules readback does not match the repository contract');
  }
  dependencies.log('Applied and verified both Scripts CDN Cache Rules.');
  return summary(true, true);
}

function parseArgs(argv: readonly string[]): SyncArgs {
  const options = parseCliOptions({
    name: 'sync:script:cdn-cache',
    args: argv,
    options: [
      '--apply',
      '--asset-origin <assetOrigin>',
      '--zone-id <zoneId>',
    ],
    unknownError: 'Usage: pnpm sync:script:cdn-cache [--apply] '
      + '[--asset-origin <origin>] [--zone-id <zone-id>]',
  });
  const assetOrigin = stringValue(options.assetOrigin, DEFAULT_SCRIPT_CDN_ORIGIN)!;
  const zoneId = typeof options.zoneId === 'string'
    ? options.zoneId
    : process.env.CLOUDFLARE_ZONE_ID ?? '';
  if (!zoneId.trim()) {
    throw new Error('CDN Cache Rule sync requires --zone-id or CLOUDFLARE_ZONE_ID');
  }
  return { apply: options.apply === true, assetOrigin, zoneId: zoneId.trim() };
}

function stringValue(
  value: unknown,
  fallback: string | undefined,
): string | undefined {
  return typeof value === 'string' ? value : fallback;
}

export function createCloudflareDependencies(
  zoneId: string,
  options: Readonly<{ token?: Promise<string>; log?: (message: string) => void }> = {},
): ScriptCdnCacheSyncDependencies {
  const token = options.token ?? readWranglerAuthToken();
  const entrypointPath = `/zones/${zoneId}/rulesets/phases/${CACHE_RULES_PHASE}/entrypoint`;

  return {
    async readRuleset() {
      const response = await cloudflareRequest(token, entrypointPath, { method: 'GET' });
      if (response.status === 404) return null;
      return decodeCloudflareCacheRulesetResponse(response.body);
    },
    async createRuleset(rules) {
      const response = await cloudflareRequest(token, entrypointPath, {
        method: 'PUT',
        body: JSON.stringify({
          rules: rules.map(scriptCdnCacheRuleInput),
        }),
      });
      assertCloudflareCacheRulesResponse(response.body);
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
      assertCloudflareCacheRulesResponse(response.body);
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
      assertCloudflareCacheRulesResponse(response.body);
    },
    log: options.log ?? ((message) => console.log(message)),
  };
}

async function cloudflareRequest(
  token: Promise<string>,
  pathname: string,
  init: RequestInit,
): Promise<{ status: number; body: CloudflareCacheRulesResponse }> {
  const response = await fetch(`${CLOUDFLARE_API_ORIGIN}${pathname}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${await token}`,
      'Content-Type': 'application/json',
    },
  });
  const source = await response.text();
  let body: CloudflareCacheRulesResponse;
  try {
    body = decodeCloudflareCacheRulesResponse(JSON.parse(source) as unknown);
  } catch (error) {
    throw new Error(
      `Cloudflare Cache Rules returned unreadable JSON (${response.status})`,
      { cause: error },
    );
  }
  if (!response.ok && response.status !== 404) {
    assertCloudflareCacheRulesResponse(body);
    throw new Error(`Cloudflare Cache Rules request failed (${response.status})`);
  }
  return { status: response.status, body };
}

async function main(): Promise<void> {
  loadScriptsToolingEnv();
  const args = parseArgs(process.argv.slice(2));
  await syncScriptCdnCacheRules(
    args.apply,
    args.assetOrigin,
    createCloudflareDependencies(args.zoneId),
  );
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
