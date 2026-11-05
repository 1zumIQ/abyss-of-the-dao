import { defineOperation } from '../../../kernel/operation';
import { readPublicKeyRegistry, readRegistryRelease } from '../../creator/release-verification';
import { workshopPackageGetContract } from '../package-contract';
import { readPublishedPackage } from '../package-client';
import { operatorClient } from '../stages';

export default defineOperation(workshopPackageGetContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const detail = await context.steps.run('read-package', () => readPublishedPackage(client, input));
  const keys = input.content ? await context.steps.run('read-key-registry', () => readPublicKeyRegistry(client)) : null;
  const recorded = keys === null ? null : await context.steps.run('read-registry-release', () => readRegistryRelease(client, keys, {
    packageId: input.package, version: detail.overview.version,
  }, context.signal));
  const artifactPath = await context.artifacts.writeJson('package.json', {
    ...detail, ...(recorded === null ? {} : { releaseDocument: recorded.document }),
  });
  return {
    status: 'passed', artifactPath,
    data: {
      target: input.target, ...detail.overview, relations: detail.relations, entries: detail.entries,
      relationsComplete: !detail.relations.truncated, hasEntryPreview: detail.entryPreview !== null,
      contentVerified: recorded !== null,
      ...(recorded === null ? {} : { registryGeneration: recorded.generation, releaseDocumentSha256: recorded.releaseDocument.sha256 }),
    },
  };
});
