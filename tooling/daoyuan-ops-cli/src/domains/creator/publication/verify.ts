import { defineOperation } from '../../../kernel/operation';
import { readRegexArtifact } from '../artifact';
import { creatorPublicationVerifyContract } from '../contract';
import { verifyPublishedRegex } from '../release-verification';
import { operatorClient } from '../../auth/operator-client';
import * as Effect from 'effect/Effect';
import { step } from '../../../kernel/step';

export default defineOperation(creatorPublicationVerifyContract, Effect.fn('ops-cli.creator.publication.verify')(function* (input, context) {
  const artifact = yield* step(context, 'read-artifact', readRegexArtifact(context.repositoryRoot, input.artifact));
  const client = yield* operatorClient(input.target, context);
  const verified = yield* verifyPublishedRegex(client, { packageId: input.package, version: input.version }, artifact, {
    signal: context.signal,
    step: (name, run) => step(context, name, run),
  });
  return { status: 'passed', data: { target: input.target, artifact: artifact.path, ...verified } };
}));
