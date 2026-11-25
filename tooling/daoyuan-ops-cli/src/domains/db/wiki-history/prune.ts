import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { dbWikiHistoryPruneContract } from '../contract';

export default defineOperation(dbWikiHistoryPruneContract, async ({ target, run = [], revision = [], apply }, context) => {
  if (run.length === 0 && revision.length === 0) throw failed('Name at least one --run or --revision');
  const result = await context.steps.run(apply ? 'prune-history' : 'plan-history-prune', () => (
    context.subject.provision.prune({
      target, apply, runIds: run.map((id) => id.toLowerCase()), revisionIds: revision.map((id) => id.toLowerCase()),
    }, provisionContext(context))
  ));
  const data = { target, ...result };
  const artifactPath = await context.artifacts.writeJson(
    result.applied ? 'wiki-history-prune-receipt.json' : 'wiki-history-prune-plan.json', data,
  );
  return result.blockers.length > 0
    ? { status: 'failed', reason: 'Some named records still have live uses', artifactPath, data }
    : { status: 'passed', artifactPath, data };
});
