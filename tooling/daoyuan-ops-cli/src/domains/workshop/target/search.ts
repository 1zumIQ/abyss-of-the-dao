import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../../kernel/operation';
import { workshopTargetSearchContract } from '../package-contract';
import { searchDependencyTargets } from '../package-client';
import { operatorClient } from '../stages';

export default defineOperation(workshopTargetSearchContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const targets: unknown[] = [];
  const cursors = new Set<string>();
  let nextCursor: string | null = null;
  let pages = 0;
  do {
    pages += 1;
    const page = await context.steps.run(`read-page-${pages}`, () => searchDependencyTargets(client, input.query, nextCursor));
    targets.push(...page.targets);
    nextCursor = page.nextCursor;
    if (nextCursor !== null) {
      if (cursors.has(nextCursor)) throw failed('The dependency target search returned a repeated pagination cursor');
      cursors.add(nextCursor);
    }
  } while (input.all && nextCursor !== null);
  const data = { target: input.target, query: input.query, pages, count: targets.length, complete: nextCursor === null, nextCursor, targets };
  return { status: 'passed', artifactPath: await context.artifacts.writeJson('targets.json', data), data };
});
