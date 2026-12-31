import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../../kernel/operation';
import { workshopSubmissionListContract } from '../review-contract';
import { operatorClient } from '../../auth/operator-client';
import { listReviewSubmissions } from '../review-client';
import { step } from '../../../kernel/step';

export default defineOperation(workshopSubmissionListContract, Effect.fn('ops-cli.workshop.submission.list')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const items: unknown[] = [];
  // Waiting submissions the Workshop could not verify, which it names without listing them.
  const unavailable: unknown[] = [];
  const cursors = new Set<string>();
  let nextCursor = input.cursor ?? null;
  let pages = 0;
  do {
    pages += 1;
    const page = yield* step(context, `read-page-${pages}`, listReviewSubmissions(client, {
      packageType: input.packageType, limit: Number(input.limit), cursor: nextCursor,
    }));
    items.push(...page.items);
    unavailable.push(...page.unavailable);
    nextCursor = page.nextCursor;
    if (nextCursor !== null) {
      if (cursors.has(nextCursor)) return yield* Effect.fail(failed('The review queue returned a repeated pagination cursor'));
      cursors.add(nextCursor);
    }
  } while (input.all && nextCursor !== null);
  const data = { target: input.target, packageType: input.packageType, pages, count: items.length, complete: nextCursor === null, nextCursor, items, unavailable };
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('review-queue.json', data));
  return { status: 'passed', artifactPath, data };
}));
