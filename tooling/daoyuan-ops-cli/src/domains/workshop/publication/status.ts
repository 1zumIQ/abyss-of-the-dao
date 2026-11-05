import { defineOperation } from '../../../kernel/operation';
import { describePublication, operatorClient } from '../stages';
import { readPublication } from '../client';
import { workshopPublicationStatusContract } from '../review-contract';

export default defineOperation(workshopPublicationStatusContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const publication = await context.steps.run('read-publication', () => readPublication(client, input.publicationId));
  const artifactPath = await context.artifacts.writeJson('publication.json', publication);
  return { status: 'passed', artifactPath, data: { target: input.target, ...describePublication(publication) } };
});
