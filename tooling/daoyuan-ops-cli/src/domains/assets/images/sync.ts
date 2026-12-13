import { defineOperation } from '../../../kernel/operation';
import { imagesSyncContract } from '../contract';
import { reportImageSync, runImageSync } from './shared';
import * as Effect from 'effect/Effect';
import { step } from '../../../kernel/step';

/**
 * Plans, or with `apply` uploads, the selected versions' image variants. The
 * manifest is written only after every source succeeded and the uploads landed.
 */
export default defineOperation(imagesSyncContract, Effect.fn('ops-cli.assets.images.sync')(function* (input, context) {
  const run = yield* runImageSync({ ...input, dryRun: !input.apply, verifyContent: false }, context);
  const { next } = run;
  if (input.apply && next) {
    yield* step(context, 'write-manifest', Effect.gen(function* () {
  return context.subject.provision.writeManifest(next);
}));
  } else {
    context.steps.skip('write-manifest', input.apply ? 'Image sources failed' : 'Dry run; pass --apply to write');
  }
  const { artifactPath, data } = yield* reportImageSync(run, context, 'image-sync.json');
  const manifestWritten = input.apply && next !== null;
  const result = { ...data, applied: data.uploaded > 0 || manifestWritten, manifestWritten };
  if (data.failures > 0) {
    return { status: 'failed', reason: `${data.failures} image source(s) failed to sync`, artifactPath, data: result };
  }
  return { status: 'passed', artifactPath, data: result };
}));
