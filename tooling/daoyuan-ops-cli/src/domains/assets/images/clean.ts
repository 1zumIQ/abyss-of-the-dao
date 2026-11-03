import { defineOperation } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { imagesCleanContract } from '../contract';

const SAMPLE_SIZE = 20;

/**
 * Lists the direct children of an image prefix and deletes, with `apply`, those
 * the current manifest no longer references. Apply only after the Catalog
 * artifacts built from that manifest are deployed.
 */
export default defineOperation(imagesCleanContract, async (input, context) => {
  const images = context.subject.provision;
  let directory: string;
  try {
    directory = images.cleanupDirectory(input.directory);
  } catch (error) {
    return { status: 'failed', reason: (error as Error).message };
  }
  const manifest = await context.steps.run('read-manifest', async () => images.readCleanupManifest());
  const client = await context.steps.run('resolve-credentials', () => images.cleanupClient(provisionContext(context)));
  const result = await context.steps.run(input.apply ? 'apply-cleanup' : 'plan-cleanup', () => (
    images.clean({ manifest, directory, apply: input.apply, client })
  ));
  const artifactPath = await context.artifacts.writeJson('image-cleanup.json', result);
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
});
