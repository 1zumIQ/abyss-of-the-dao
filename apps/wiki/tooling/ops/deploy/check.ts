import { runCommand } from '@daoyuan/cli/command';
import { defineOperation } from '@daoyuan/cli/operation';
import { wikiDeployCheckContract } from '@daoyuan/ops-cli/contracts/deploy';

import { runWikiWrangler } from '../../cloudflare/run-wrangler';
import { assertWikiDeploymentInput } from './input';

export default defineOperation(wikiDeployCheckContract, async ({ target }, context) => {
  await context.steps.run('read-deployment-input', () => assertWikiDeploymentInput(context.workspaceRoot, target));
  const options = { environment: context.environment, runCommand, projectRoot: context.workspaceRoot };
  await context.steps.run('build', () => runWikiWrangler(target, 'build', options));
  const result = await context.steps.run('dry-run-upload', () => runWikiWrangler(target, 'check', options));
  return { status: 'passed', data: { app: 'wiki', target, worker: result.worker } };
});
