import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { dbWikiHistoryPruneContract } from '../contract';
import { step } from '../../../kernel/step';

export default defineOperation(dbWikiHistoryPruneContract, Effect.fn('ops-cli.db.wiki-history.prune')(function* ({ target, run = [], revision = [], apply }, context) {
  if (run.length === 0 && revision.length === 0) return yield* Effect.fail(failed('Name at least one --run or --revision'));
  const result = yield* step(context, apply ? 'prune-history' : 'plan-history-prune', portStep(() => (
    context.subject.provision.prune({
      target, apply, runIds: run.map((id) => id.toLowerCase()), revisionIds: revision.map((id) => id.toLowerCase()),
    }, provisionContext(context))
  )));
  const data = { target, ...result };
  const artifactPath = yield* awaitPort(context.artifacts.writeJson(
    result.applied ? 'wiki-history-prune-receipt.json' : 'wiki-history-prune-plan.json', data,
  ));
  return result.blockers.length > 0
    ? { status: 'failed', reason: 'Some named records still have live uses', artifactPath, data }
    : { status: 'passed', artifactPath, data };
}));
