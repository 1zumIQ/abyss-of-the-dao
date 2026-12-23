import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';

import { defineOperation } from '../../../kernel/operation';
import { operatorClient } from '../../auth/operator-client';
import { describePublication, waitForPublication } from '../stages';
import { WORKSHOP_PUBLICATION_WAIT_MAX_SECONDS, workshopPublicationWaitContract } from '../review-contract';
import { step } from '../../../kernel/step';

export default defineOperation(workshopPublicationWaitContract, Effect.fn('ops-cli.workshop.publication.wait')(function* (input, context) {
  const seconds = Number(input.timeoutSeconds);
  if (seconds > WORKSHOP_PUBLICATION_WAIT_MAX_SECONDS) return yield* Effect.fail(failed(`--timeout-seconds is at most ${WORKSHOP_PUBLICATION_WAIT_MAX_SECONDS}`));
  const client = yield* operatorClient(input.target, context);
  const publication = yield* step(context, 'wait-publication', waitForPublication(client, input.publicationId, {
    timeoutMs: seconds * 1_000, signal: context.signal,
  }), { debug: { operation: 'workshop.publication.status', input: { target: input.target, publicationId: input.publicationId } } });
  return { status: 'passed', data: { target: input.target, ...describePublication(publication) } };
}));
