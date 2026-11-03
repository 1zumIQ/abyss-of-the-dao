import { defineOperation } from '@daoyuan/cli/operation';
import { scriptsPublishContract } from '@daoyuan/ops-cli/contracts/scripts';

import { readScriptsToolingEnv } from '../../env/load-env';
import { publishScriptAssets } from '../../release/publish-script-assets';

/** A dry run uploads nothing; it reports the objects a publish or promotion would write. */
export default defineOperation(scriptsPublishContract, async (input, context) => {
  // The Scripts env files may hold CLOUDFLARE_ZONE_ID and Wrangler credentials.
  const environment = readScriptsToolingEnv(context.environment, { projectRoot: context.workspaceRoot });
  await context.steps.run(input.apply ? 'publish' : 'plan-publish', () => publishScriptAssets({
    channel: input.channel,
    ...(input.appOrigin === undefined ? {} : { appOrigin: input.appOrigin }),
    ...(input.promote === undefined ? {} : { promote: input.promote }),
    allowDirty: input.allowDirty,
    dryRun: !input.apply,
    outputRoot: context.workspaceRoot,
    environment,
    log: (message) => context.log.info(message),
  }));
  return {
    status: 'passed',
    data: { channel: input.channel, applied: input.apply, promote: input.promote ?? null },
  };
});
