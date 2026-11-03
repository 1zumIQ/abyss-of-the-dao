import { blocked, defineOperation, failed, type OperationResult } from '@daoyuan/cli/operation';
import { resolveCloudflareZoneId } from '@daoyuan/cli/target';

import { DEFAULT_SCRIPT_CDN_ORIGIN } from '../../build-script-assets';
import { readScriptsToolingEnv } from '../../load-env';
import { readWranglerAuthToken } from '../../script-cloudflare-auth';
import {
  createCloudflareDependencies,
  syncScriptCdnCacheRules,
  type ScriptCdnCacheSyncSummary,
} from '../../sync-script-cdn-cache';
import { scriptsSyncRulesContract } from './contract';

/** `--check` turns drift into a failure; a dry run otherwise reports the plan and passes. */
export function scriptCdnCacheSyncOutcome(
  summary: ScriptCdnCacheSyncSummary,
  check: boolean,
): Pick<OperationResult, 'status' | 'reason'> {
  if (check && summary.drift) {
    return {
      status: 'failed',
      reason: `Scripts CDN Cache Rules have drifted: ${summary.update.length} to update, ${summary.add.length} to add`,
    };
  }
  return { status: 'passed' };
}

export default defineOperation(scriptsSyncRulesContract, async (input, context) => {
  if (input.check && input.apply) {
    throw failed('--check and --apply are mutually exclusive', { missing: ['check', 'apply'] });
  }
  // The legacy script loads the Scripts env files; CLOUDFLARE_ZONE_ID may live there.
  const environment = readScriptsToolingEnv(context.environment, { projectRoot: context.workspaceRoot });
  const zoneId = resolveCloudflareZoneId(input.zoneId, environment);
  if (!zoneId) {
    throw blocked('Scripts CDN Cache Rules require --zone-id or CLOUDFLARE_ZONE_ID', { missing: ['CLOUDFLARE_ZONE_ID'] });
  }
  const token = await context.steps.run('resolve-credentials', async () => {
    try {
      return await readWranglerAuthToken({ repositoryRoot: context.repositoryRoot, environment });
    } catch {
      throw blocked('Cloudflare authentication is unavailable: run wrangler login or set CLOUDFLARE_API_TOKEN', {
        missing: ['CLOUDFLARE_API_TOKEN'],
      });
    }
  });
  const dependencies = createCloudflareDependencies(zoneId, {
    token: Promise.resolve(token),
    log: (message) => context.log.info(message),
  });
  const summary = await context.steps.run(input.apply ? 'apply-rules' : 'plan-rules', () => (
    syncScriptCdnCacheRules(input.apply, DEFAULT_SCRIPT_CDN_ORIGIN, dependencies)
  ));
  return { ...scriptCdnCacheSyncOutcome(summary, input.check), data: summary };
});
