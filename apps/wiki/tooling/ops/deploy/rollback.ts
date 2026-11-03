import { runCommand } from '@daoyuan/cli/command';
import { defineOperation } from '@daoyuan/cli/operation';
import { wikiDeployRollbackContract } from '@daoyuan/ops-cli/contracts/deploy';

import { runWikiWrangler, wikiWorkerName } from '../../cloudflare/run-wrangler';
import { assertWikiBuiltBundle, assertWikiDeploymentInput } from './input';

export default defineOperation(wikiDeployRollbackContract, async ({ target, version, apply }, context) => {
  const worker = wikiWorkerName(target);
  if (!apply) {
    context.steps.skip('apply-rollback', 'Dry run: pass --apply to roll back');
    return { status: 'passed', data: { app: 'wiki', target, worker, version, applied: false } };
  }
  await context.steps.run('read-deployment-input', async () => {
    await assertWikiDeploymentInput(context.workspaceRoot, target);
    await assertWikiBuiltBundle(context.workspaceRoot, target);
  });
  // Wrangler reads the Worker identity from the locally built bundle config.
  await context.steps.run('apply-rollback', () => runWikiWrangler(target, 'rollback', {
    environment: context.environment,
    runCommand,
    projectRoot: context.workspaceRoot,
    versionId: version,
  }));
  return { status: 'passed', data: { app: 'wiki', target, worker, version, applied: true } };
});
