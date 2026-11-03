import { relative } from 'node:path';

import { blocked } from '@daoyuan/cli/operation';
import { requireTargetEnvironmentFile, targetEnvironmentFileName } from '@daoyuan/cli/target';
import { assertWorkersBuildArtifact } from '@daoyuan/workers-builds/artifact';

import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { deployCheckContract } from './contract';
import { blockingInvalidInput, invalidDeploymentVariables } from './deployment-input';

/**
 * One pipeline for every declared Worker: read the deployment input, build
 * when the Worker declares a build, assert the generated artifact when it
 * declares one, then dry-run the deploy through the Worker's own library.
 */
export default defineOperation(deployCheckContract, async ({ target }, context) => {
  const { worker } = context.subject;
  // Targets without a Worker for `target` are skipped before the run.
  const workerName = worker.workers[target]!;
  const workspace = relative(context.repositoryRoot, context.workspaceRoot);
  const deploy = await worker.deploy.load();
  const app = provisionContext(context);

  await context.steps.run('read-deployment-input', async () => {
    if (worker.deploymentInput === 'cloudflare-env-file') {
      await requireTargetEnvironmentFile({ workspaceRoot: context.workspaceRoot, workspace, kind: 'cloudflare', target });
    }
    if (!deploy.readInput) return;
    try {
      await deploy.readInput(target, app);
    } catch (error) {
      // Parser errors other than the variable list (an empty origin's URL
      // TypeError) can carry the offending value, so they are not chained.
      throw blocked(`${worker.name} ${target} Cloudflare deployment input is incomplete or invalid`, {
        missing: invalidDeploymentVariables(error) ?? [targetEnvironmentFileName(workspace, 'cloudflare', target)],
      });
    }
  });
  if (deploy.build) {
    await context.steps.run('build', () => blockingInvalidInput(worker.name, target, () => deploy.build!(target, app)));
  } else {
    context.steps.skip('build', 'Wrangler bundles this Worker during the dry run');
  }
  if (worker.artifact) {
    await context.steps.run('verify-artifact', () => assertWorkersBuildArtifact(
      { projectRoot: context.workspaceRoot, label: worker.name },
      workerName,
    ));
  } else {
    context.steps.skip('verify-artifact', 'The Worker declares no generated Workers Builds artifact');
  }
  const result = await context.steps.run('dry-run', () => blockingInvalidInput(worker.name, target, () => deploy.dryRun(target, app)));
  return {
    status: 'passed',
    data: {
      target,
      worker: workerName,
      ...(result.outdir ? { outdir: relative(context.repositoryRoot, result.outdir) } : {}),
    },
  };
});
