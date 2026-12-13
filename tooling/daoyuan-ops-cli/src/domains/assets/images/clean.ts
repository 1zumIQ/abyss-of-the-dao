import { defineOperation } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { imagesCleanContract } from '../contract';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../../kernel/step';

const SAMPLE_SIZE = 20;

/**
 * Lists the direct children of an image prefix and deletes, with `apply`, those
 * the current manifest no longer references. Apply only after the Catalog
 * artifacts built from that manifest are deployed.
 */
export default defineOperation(imagesCleanContract, Effect.fn('ops-cli.assets.images.clean')(function* (input, context) {
  const images = context.subject.provision;
  let directory: string;
  try {
    directory = images.cleanupDirectory(input.directory);
  } catch (error) {
    return { status: 'failed', reason: (error as Error).message };
  }
  const manifest = yield* step(context, 'read-manifest', Effect.gen(function* () {
  return images.readCleanupManifest();
}));
  const client = yield* step(context, 'resolve-credentials', portStep(() => images.cleanupClient(provisionContext(context))));
  const result = yield* step(context, input.apply ? 'apply-cleanup' : 'plan-cleanup', portStep(() => (
    images.clean({ manifest, directory, apply: input.apply, client })
  )));
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('image-cleanup.json', result));
  return {
    status: 'passed',
    artifactPath,
    data: {
      directory: result.directory,
      applied: result.deletedKeys.length > 0,
      referenced: result.referencedKeys.length,
      unused: result.unusedKeys.length,
      deleted: result.deletedKeys.length,
      unusedSample: result.unusedKeys.slice(0, SAMPLE_SIZE),
    },
  };
}));
