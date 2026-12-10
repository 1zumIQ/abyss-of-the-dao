import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../../kernel/operation';
import { describePublication, operatorClient, waitForPublication } from '../stages';
import { WORKSHOP_PUBLICATION_WAIT_MAX_SECONDS, workshopPublicationWaitContract } from '../review-contract';

export default defineOperation(workshopPublicationWaitContract, async (input, context) => {
  const seconds = Number(input.timeoutSeconds);
  if (seconds > WORKSHOP_PUBLICATION_WAIT_MAX_SECONDS) throw failed(`--timeout-seconds is at most ${WORKSHOP_PUBLICATION_WAIT_MAX_SECONDS}`);
  const client = await operatorClient(input.target, context);
  const publication = await context.steps.run('wait-publication', () => waitForPublication(client, input.publicationId, {
    timeoutMs: seconds * 1_000, signal: context.signal, runner: context.runner,
  }), { debug: { operation: 'workshop.publication.status', input: { target: input.target, publicationId: input.publicationId } } });
  return { status: 'passed', data: { target: input.target, ...describePublication(publication) } };
});
