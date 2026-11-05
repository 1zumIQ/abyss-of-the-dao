import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../../kernel/operation';
import { workshopSubmissionListContract } from '../review-contract';
import { operatorClient } from '../stages';
import { listReviewSubmissions } from '../review-client';

export default defineOperation(workshopSubmissionListContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const items: unknown[] = [];
  const cursors = new Set<string>();
  let cursor = input.cursor ?? null;
  let nextCursor: string | null = null;
  let pages = 0;
  do {
    pages += 1;
    const page = await context.steps.run(`read-page-${pages}`, () => listReviewSubmissions(client, {
      packageType: input.packageType, limit: Number(input.limit), cursor,
    }));
    items.push(...page.items);
    nextCursor = page.nextCursor;
    if (nextCursor !== null) {
      if (cursors.has(nextCursor)) throw failed('The review queue returned a repeated pagination cursor');
      cursors.add(nextCursor);
    }
    cursor = nextCursor;
  } while (input.all && nextCursor !== null);
  const data = { target: input.target, packageType: input.packageType, pages, count: items.length, complete: nextCursor === null, nextCursor, items };
  const artifactPath = await context.artifacts.writeJson('review-queue.json', data);
  return { status: 'passed', artifactPath, data };
});
