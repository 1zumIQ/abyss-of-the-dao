import { defineOperation } from '@daoyuan/cli/operation';

import { imagesVerifyContract } from '@daoyuan/ops-cli/contracts/assets';
import { reportImageSync, runImageSync } from './shared';

/**
 * A content-verifying dry run of the sync engine: it downloads every source and
 * managed variant, checks their SHA-256 against the manifest and R2, and passes
 * only when nothing would upload and the manifest would not change.
 */
export default defineOperation(imagesVerifyContract, async (input, context) => {
  const run = await runImageSync({ ...input, force: false, dryRun: true, verifyContent: true }, context);
  const { artifactPath, data } = await reportImageSync(run, context, 'image-verify.json');
  const drift = data.plannedUploads + data.manifestEntries.added + data.manifestEntries.removed + data.manifestEntries.changed;
  if (data.failures > 0) {
    return { status: 'failed', reason: `${data.failures} image source(s) failed verification`, artifactPath, data };
  }
  if (drift > 0) {
    return {
      status: 'failed',
      reason: `${data.plannedUploads} object(s) missing from R2 and ${
        drift - data.plannedUploads
      } manifest entr(ies) out of date; run daoyuan assets images sync`,
      artifactPath,
      data,
    };
  }
  return { status: 'passed', artifactPath, data };
});
