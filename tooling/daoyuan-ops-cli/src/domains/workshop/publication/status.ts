import { defineOperation } from '../../../kernel/operation';
import { operatorClient } from '../../auth/operator-client';
import { describePublication } from '../stages';
import { readPublication } from '../client';
import { workshopPublicationStatusContract } from '../review-contract';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { step } from '../../../kernel/step';

export default defineOperation(workshopPublicationStatusContract, Effect.fn('ops-cli.workshop.publication.status')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const publication = yield* step(context, 'read-publication', readPublication(client, input.publicationId));
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('publication.json', publication));
  return { status: 'passed', artifactPath, data: { target: input.target, ...describePublication(publication) } };
}));
