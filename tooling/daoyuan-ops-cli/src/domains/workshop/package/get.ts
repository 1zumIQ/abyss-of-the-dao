import { defineOperation } from '../../../kernel/operation';
import { readPublicKeyRegistry, readRegistryRelease } from '../../creator/release-verification';
import { workshopPackageGetContract } from '../package-contract';
import { readPublishedPackage } from '../package-client';
import { operatorClient } from '../../auth/operator-client';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { step } from '../../../kernel/step';

export default defineOperation(workshopPackageGetContract, Effect.fn('ops-cli.workshop.package.get')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const detail = yield* step(context, 'read-package', readPublishedPackage(client, input));
  const keys = input.content ? (yield* step(context, 'read-key-registry', readPublicKeyRegistry(client))) : null;
  const recorded = keys === null ? null : (yield* step(context, 'read-registry-release', readRegistryRelease(client, keys, {
    packageId: input.package, version: detail.overview.version,
  }, context.signal)));
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('package.json', {
    ...detail, ...(recorded === null ? {} : { releaseDocument: recorded.document }),
  }));
  return {
    status: 'passed', artifactPath,
    data: {
      target: input.target, ...detail.overview, relations: detail.relations, entries: detail.entries,
      relationsComplete: !detail.relations.truncated, hasEntryPreview: detail.entryPreview !== null,
      contentVerified: recorded !== null,
      ...(recorded === null ? {} : { registryGeneration: recorded.generation, releaseDocumentSha256: recorded.releaseDocument.sha256 }),
    },
  };
}));
