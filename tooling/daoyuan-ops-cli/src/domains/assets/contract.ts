import { switchFlag } from '@daoyuan/cli/operation';
import * as z from 'zod';

import { defineOperationContract, inProvision } from '../../kernel/operation';

/**
 * Catalog image assets live in one R2 bucket shared by every environment, so
 * these operations take no target.
 */
const images = inProvision('images');

const versionSelection = {
  versions: z.array(z.string().min(1)).optional().describe('Registered catalog versions, comma separated (for example v53)'),
  all: switchFlag('Select every registered catalog version'),
};

function requireOneVersionSelection(input: Readonly<{ versions?: readonly string[]; all: boolean }>, context: z.RefinementCtx) {
  const hasVersions = (input.versions?.length ?? 0) > 0;
  if (hasVersions && input.all) {
    context.addIssue({ code: 'custom', path: ['versions'], message: 'Pass either --versions or --all, not both' });
  } else if (!hasVersions && !input.all) {
    context.addIssue({ code: 'custom', path: ['versions'], message: 'Pass --versions <version,...> or --all' });
  }
}

export const imagesVerifyContract = defineOperationContract({
  id: 'assets.images.verify',
  summary: 'Verify catalog image definitions against R2 objects and content (read-only)',
  input: z.strictObject(versionSelection).superRefine(requireOneVersionSelection),
  mutating: false,
  runsIn: images,
  timeoutMs: 3_600_000,
});

export const imagesSyncContract = defineOperationContract({
  id: 'assets.images.sync',
  summary: 'Upload missing catalog image assets to R2 and update the image manifest',
  input: z.strictObject({
    ...versionSelection,
    force: switchFlag('Re-download and re-normalize matched sources'),
    apply: switchFlag('Upload to R2 and write the image manifest'),
  }).superRefine(requireOneVersionSelection),
  mutating: true,
  runsIn: images,
  timeoutMs: 3_600_000,
});

export const imagesCleanContract = defineOperationContract({
  id: 'assets.images.clean',
  summary: 'Clean R2 images the current image manifest no longer references',
  input: z.strictObject({
    directory: z.string().min(1).optional()
      .describe('R2 prefix whose direct children are cleaned (default characters/images/v1)'),
    apply: switchFlag('Delete the unreferenced objects and verify the relisting'),
  }),
  mutating: true,
  runsIn: images,
  timeoutMs: 600_000,
});
