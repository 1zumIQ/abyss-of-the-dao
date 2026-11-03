import { blocked, defineOperation, driftOutcome } from '@daoyuan/cli/operation';
import { requireCloudflareZoneId } from '@daoyuan/cli/target';
import { cdnSyncRulesContract } from '@daoyuan/ops-cli/contracts/scripts';

import { DEFAULT_SCRIPT_CDN_ORIGIN } from '../../build-script-assets';
import { readScriptsToolingEnv } from '../../load-env';
import { readWranglerAuthToken } from '../../script-cloudflare-auth';
import { createCloudflareDependencies, syncScriptCdnCacheRules } from '../../sync-script-cdn-cache';

/** `--check` turns drift into a failure; a dry run otherwise reports the plan and passes. */
export default defineOperation(cdnSyncRulesContract, async (input, context) => {
  // The legacy script loads the Scripts env files; CLOUDFLARE_ZONE_ID may live there.
  const environment = readScriptsToolingEnv(context.environment, { projectRoot: context.workspaceRoot });
  const zoneId = requireCloudflareZoneId(input.zoneId, environment);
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
  const changes = { update: summary.update.length, add: summary.add.length };
  return { ...driftOutcome('Scripts CDN Cache Rules', changes, input.check), data: summary };
});
