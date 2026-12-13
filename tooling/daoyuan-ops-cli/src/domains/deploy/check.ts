import { relative } from 'node:path';

import { blocked } from '@daoyuan/cli/operation';
import { requireTargetEnvironmentFile, targetEnvironmentFileName } from '@daoyuan/cli/target';
import { assertWorkersBuildArtifact } from '@daoyuan/workers-builds/artifact';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { deployCheckContract } from './contract';
import { blockingInvalidInput, invalidDeploymentVariables } from './deployment-input';
import { step } from '../../kernel/step';

/**
 * One pipeline for every declared Worker: read the deployment input, build
 * when the Worker declares a build, assert the generated artifact when it
 * declares one, then dry-run the deploy through the Worker's own library.
 */
export default defineOperation(deployCheckContract, Effect.fn('ops-cli.deploy.check')(function* ({ target }, context) {
  const { worker } = context.subject;
  // Targets without a Worker for `target` are skipped before the run.
  const workerName = worker.workers[target]!;
  const workspace = relative(context.repositoryRoot, context.workspaceRoot);
  const deploy = yield* awaitPort(worker.deploy.load());
  const app = provisionContext(context);

  yield* step(context, 'read-deployment-input', Effect.gen(function* () {
    if (worker.deploymentInput === 'cloudflare-env-file') {
      yield* awaitPort(requireTargetEnvironmentFile({ workspaceRoot: context.workspaceRoot, workspace, kind: 'cloudflare', target }));
    }
    const { readInput } = deploy;
    if (!readInput) return;
    yield* portStep(() => readInput(target, app)).pipe(Effect.mapError((error) => (
      // Parser errors other than the variable list (an empty origin's URL
      // TypeError) can carry the offending value, so they are not chained.
      blocked(`${worker.name} ${target} Cloudflare deployment input is incomplete or invalid`, {
        missing: invalidDeploymentVariables(error) ?? [targetEnvironmentFileName(workspace, 'cloudflare', target)],
      })
    )));
  }));
  if (deploy.build) {
    yield* step(context, 'build', blockingInvalidInput(worker.name, target, () => deploy.build!(target, app)));
  } else {
    context.steps.skip('build', 'Wrangler bundles this Worker during the dry run');
  }
  if (worker.artifact) {
    yield* step(context, 'verify-artifact', portStep(() => assertWorkersBuildArtifact(
      { projectRoot: context.workspaceRoot, label: worker.name },
      workerName,
    )));
  } else {
    context.steps.skip('verify-artifact', 'The Worker declares no generated Workers Builds artifact');
  }
  const result = yield* step(context, 'dry-run', blockingInvalidInput(worker.name, target, () => deploy.dryRun(target, app)));
  return {
    status: 'passed',
    data: {
      target,
      worker: workerName,
      ...(result.outdir ? { outdir: relative(context.repositoryRoot, result.outdir) } : {}),
    },
  };
}));
