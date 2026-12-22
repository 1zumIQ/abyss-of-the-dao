import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../../kernel/operation';
import { workshopTargetSearchContract } from '../package-contract';
import { searchDependencyTargets } from '../package-client';
import { operatorClient } from '../../auth/operator-client';
import { step } from '../../../kernel/step';

export default defineOperation(workshopTargetSearchContract, Effect.fn('ops-cli.workshop.target.search')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const targets: unknown[] = [];
  const cursors = new Set<string>();
  let nextCursor: string | null = null;
  let pages = 0;
  do {
    pages += 1;
    const page: Effect.Success<ReturnType<typeof searchDependencyTargets>> = yield* step(
      context, `read-page-${pages}`, searchDependencyTargets(client, input.query, nextCursor),
    );
    targets.push(...page.targets);
    nextCursor = page.nextCursor;
    if (nextCursor !== null) {
      if (cursors.has(nextCursor)) return yield* Effect.fail(failed('The dependency target search returned a repeated pagination cursor'));
      cursors.add(nextCursor);
    }
  } while (input.all && nextCursor !== null);
  const data = { target: input.target, query: input.query, pages, count: targets.length, complete: nextCursor === null, nextCursor, targets };
  return { status: 'passed', artifactPath: (yield* awaitPort(context.artifacts.writeJson('targets.json', data))), data };
}));
