import { blocked, defineOperation } from '@daoyuan/cli/operation';
import { imagesCleanContract } from '@daoyuan/ops-cli/contracts/assets';

import {
  cleanUnusedImageAssets,
  createImageCleanupR2Client,
  DEFAULT_IMAGE_CLEANUP_DIRECTORY,
  IMAGE_ASSET_CLEANUP_MANIFEST_PATH,
  normalizeImageCleanupDirectory,
} from '../../../images/clean-r2-images';
import { readImageAssetManifest } from '../../../images/image-manifest';

const SAMPLE_SIZE = 20;

/**
 * Lists the direct children of an image prefix and deletes, with `apply`, those
 * the current manifest no longer references. Apply only after the Catalog
 * artifacts built from that manifest are deployed.
 */
export default defineOperation(imagesCleanContract, async (input, context) => {
  let directory: string;
  try {
    directory = normalizeImageCleanupDirectory(input.directory ?? DEFAULT_IMAGE_CLEANUP_DIRECTORY);
  } catch (error) {
    return { status: 'failed', reason: (error as Error).message };
  }
  const manifest = await context.steps.run('read-manifest', async () => readImageAssetManifest(IMAGE_ASSET_CLEANUP_MANIFEST_PATH));
  const client = await context.steps.run('resolve-credentials', async () => {
    try {
      return await createImageCleanupR2Client({ environment: context.environment });
    } catch {
      // Wrangler output can carry the token, so the cause is not kept.
      throw blocked(
        'Cloudflare R2 credentials are unavailable: set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID, or log in with wrangler for a single account',
        { missing: ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'] },
      );
    }
  });
  const result = await context.steps.run(input.apply ? 'apply-cleanup' : 'plan-cleanup', () => cleanUnusedImageAssets({
    manifest,
    directory,
    apply: input.apply,
    listObjects: client.listObjects,
    deleteObject: client.deleteObject,
  }));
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
