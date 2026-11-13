import type { EntryContentBackfillProgress } from '@daoyuan/app-manifest/provisions';

import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { dbEntryContentBackfillContract } from './contract';

const DEFAULT_MAX_PACKAGES = 100;

function capacityFailure(owners: number, consequence: string): string {
  return `Capacity preflight failed: ${owners} owner(s) would exceed the private-blob allowance; `
    + `${consequence}. See overCapacityOwners in the artifact`;
}

export default defineOperation(dbEntryContentBackfillContract, async ({ target, maxPackages, apply }, context) => {
  const backfill = context.subject.provision;
  context.log.info(`Opening Workshop ${target} entry-content backfill`);
  const environment = await context.steps.run('open-target', () => backfill.environment(target, provisionContext(context)));
  const onProgress = (progress: EntryContentBackfillProgress) => {
    const action = progress.phase === 'preflight' ? 'preflight' : 'package';
    const status = progress.status === 'failed' ? 'failed' : progress.phase === 'preflight' ? 'checked' : 'converted';
    const message = `Backfill ${action} ${progress.completedPackages}/${progress.totalPackages}: `
      + `${progress.packageRecordId} ${status} (${progress.durationMs} ms)`
      + (progress.reason ? `: ${progress.reason}` : '');
    context.log[progress.status === 'failed' ? 'error' : 'info'](message);
  };
  try {
    if (!apply) {
      context.log.info('Inventorying and preflighting all remaining packages');
      const plan = await context.steps.run('plan', () => backfill.plan(environment, { onProgress }));
      context.log.info(`Backfill plan finished: ${plan.packageCount} package(s), capacity ${plan.capacity.passed ? 'passed' : 'failed'}`);
      const artifactPath = await context.artifacts.writeJson('entry-content-backfill-plan.json', plan);
      return plan.capacity.passed
        ? { status: 'passed', artifactPath, data: { target, applied: false, plan } }
        : {
            status: 'failed',
            reason: capacityFailure(plan.capacity.overCapacityOwners.length, 'the backfill cannot run'),
            artifactPath,
            data: { target, applied: false, plan },
          };
    }
    const limit = maxPackages === undefined ? DEFAULT_MAX_PACKAGES : Number(maxPackages);
    context.log.info(`Preflighting and converting up to ${limit} package(s)`);
    const receipt = await context.steps.run('convert-packages', () => backfill.apply(environment, {
      maxPackages: limit,
      onProgress,
    }));
    context.log.info(`Backfill finished: ${receipt.convertedPackages.length} converted, `
      + `${receipt.failedPackages.length} failed, ${receipt.remainingPackageCount} remaining; `
      + `capacity ${receipt.capacity.passed ? 'passed' : 'failed'}`);
    const artifactPath = await context.artifacts.writeJson('entry-content-backfill-receipt.json', receipt);
    if (!receipt.capacity.passed) {
      return {
        status: 'failed',
        reason: capacityFailure(receipt.capacity.overCapacityOwners.length, 'nothing was converted or written'),
        artifactPath,
        data: { target, applied: false, receipt },
      };
    }
    // Failed packages keep their rows unchanged; a rerun retries them.
    return receipt.failedPackages.length === 0
      ? { status: 'passed', artifactPath, data: { target, applied: true, receipt } }
      : {
          status: 'failed',
          reason: `${receipt.failedPackages.length} package(s) were not converted; see the receipt and rerun`,
          artifactPath,
          data: { target, applied: true, receipt },
        };
  } finally {
    await backfill.close(environment);
  }
});
