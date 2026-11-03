import { defineOperation } from '@daoyuan/cli/operation';
import { imagesSyncContract } from '@daoyuan/ops-cli/contracts/assets';

import { writeImageAssetManifest } from '../../../images/image-manifest';
import { IMAGE_ASSET_MANIFEST_PATH } from '../../../images/sync-r2-images';
import { reportImageSync, runImageSync } from './shared';

/**
 * Plans, or with `apply` uploads, the selected versions' image variants. The
 * manifest is written only after every source succeeded and the uploads landed.
 */
export default defineOperation(imagesSyncContract, async (input, context) => {
  const run = await runImageSync({ ...input, dryRun: !input.apply, verifyContent: false }, context);
  const { next } = run;
  if (input.apply && next) {
    await context.steps.run('write-manifest', async () => writeImageAssetManifest(next, IMAGE_ASSET_MANIFEST_PATH));
  } else {
    context.steps.skip('write-manifest', input.apply ? 'Image sources failed' : 'Dry run; pass --apply to write');
  }
  const { artifactPath, data } = await reportImageSync(run, context, 'image-sync.json');
  const manifestWritten = input.apply && next !== null;
  const result = { ...data, applied: data.uploaded > 0 || manifestWritten, manifestWritten };
  if (data.failures > 0) {
    return { status: 'failed', reason: `${data.failures} image source(s) failed to sync`, artifactPath, data: result };
  }
  return { status: 'passed', artifactPath, data: result };
});
