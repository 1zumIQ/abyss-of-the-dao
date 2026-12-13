
import { defineOperation } from '../../../kernel/operation';
import { imagesVerifyContract } from '../contract';
import { reportImageSync, runImageSync } from './shared';
import * as Effect from 'effect/Effect';

/**
 * A content-verifying dry run of the sync engine: it downloads every source and
 * managed variant, checks their SHA-256 against the manifest and R2, and passes
 * only when nothing would upload and the manifest would not change.
 */
export default defineOperation(imagesVerifyContract, Effect.fn('ops-cli.assets.images.verify')(function* (input, context) {
  const run = yield* runImageSync({ ...input, force: false, dryRun: true, verifyContent: true }, context);
  const { artifactPath, data } = yield* reportImageSync(run, context, 'image-verify.json');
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
}));
