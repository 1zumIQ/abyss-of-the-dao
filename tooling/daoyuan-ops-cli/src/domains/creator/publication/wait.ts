import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../../kernel/operation';
import { CREATOR_PUBLICATION_WAIT_MAX_SECONDS, creatorPublicationWaitContract } from '../contract';
import { describePublication, operatorClient, waitForPublication } from '../../workshop/stages';

export default defineOperation(creatorPublicationWaitContract, async (input, context) => {
  const seconds = Number(input.timeoutSeconds);
  if (seconds > CREATOR_PUBLICATION_WAIT_MAX_SECONDS) {
    throw failed(`--timeout-seconds is at most ${CREATOR_PUBLICATION_WAIT_MAX_SECONDS}`);
  }
  const client = await operatorClient(input.target, context);
  const publication = await context.steps.run('wait-publication', () => waitForPublication(client, input.publicationId, {
    timeoutMs: seconds * 1_000,
    signal: context.signal,
  }), { debug: { operation: 'creator.publication.status', input: { target: input.target, publicationId: input.publicationId } } });
  return { status: 'passed', data: { target: input.target, ...describePublication(publication) } };
});
