import { defineOperation } from '../../../kernel/operation';
import { readRegexArtifact } from '../artifact';
import { creatorPublicationVerifyContract } from '../contract';
import { verifyPublishedRegex } from '../release-verification';
import { operatorClient } from '../../workshop/stages';

export default defineOperation(creatorPublicationVerifyContract, async (input, context) => {
  const artifact = await context.steps.run('read-artifact', () => readRegexArtifact(context.repositoryRoot, input.artifact));
  const client = await operatorClient(input.target, context);
  const verified = await verifyPublishedRegex(client, { packageId: input.package, version: input.version }, artifact, {
    signal: context.signal,
    step: (name, run) => context.steps.run(name, run),
  });
  return { status: 'passed', data: { target: input.target, artifact: artifact.path, ...verified } };
});
