import { runCommand } from '@daoyuan/cli/command';
import type { DeployProvision, ProvisionContext } from '@daoyuan/app-manifest/provisions';

import { runWikiWrangler } from './run-wrangler';

const options = (context: ProvisionContext) => ({
  environment: context.environment,
  runCommand,
  projectRoot: context.workspaceRoot,
});

/** The Wiki Worker's isolated build and version-upload dry run, for `deploy check`. */
export const wikiDeploy = {
  async build(target, context) {
    await runWikiWrangler(target, 'build', options(context));
  },
  async dryRun(target, context) {
    await runWikiWrangler(target, 'check', options(context));
    return {};
  },
} satisfies DeployProvision;
