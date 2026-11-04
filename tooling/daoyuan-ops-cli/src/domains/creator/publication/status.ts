import { defineOperation } from '../../../kernel/operation';
import { creatorPublicationStatusContract } from '../contract';
import { describePublication, operatorClient } from '../stages';
import { readPublication } from '../workshop';

export default defineOperation(creatorPublicationStatusContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const publication = await context.steps.run('read-publication', () => readPublication(client, input.publicationId));
  return { status: 'passed', data: { target: input.target, ...describePublication(publication) } };
});
