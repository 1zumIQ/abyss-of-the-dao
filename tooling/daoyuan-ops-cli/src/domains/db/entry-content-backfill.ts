import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { dbEntryContentBackfillContract } from './contract';

const DEFAULT_MAX_PACKAGES = 100;

export default defineOperation(dbEntryContentBackfillContract, async ({ target, maxPackages, apply }, context) => {
  const backfill = context.subject.provision;
  const environment = await context.steps.run('open-target', () => backfill.environment(target, provisionContext(context)));
  try {
    if (!apply) {
      const plan = await context.steps.run('plan', () => backfill.plan(environment));
      const artifactPath = await context.artifacts.writeJson('entry-content-backfill-plan.json', plan);
      return { status: 'passed', artifactPath, data: { target, applied: false, plan } };
    }
    const receipt = await context.steps.run('convert-packages', () => backfill.apply(environment, {
      maxPackages: maxPackages === undefined ? DEFAULT_MAX_PACKAGES : Number(maxPackages),
    }));
    const artifactPath = await context.artifacts.writeJson('entry-content-backfill-receipt.json', receipt);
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
