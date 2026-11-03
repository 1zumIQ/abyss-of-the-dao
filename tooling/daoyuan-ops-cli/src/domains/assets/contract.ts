import { defineOperationContract, switchFlag } from '@daoyuan/cli/operation';
import { z } from 'zod';

import { implementedBy } from '../owners';

/**
 * Catalog image assets live in one R2 bucket shared by every environment, so
 * these operations take no target. The image normalizer is server-only.
 */
const images = (action: string) => implementedBy('data', ['assets', 'images', action], { conditions: ['react-server'] });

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
  id: 'data.assets.images.verify',
  summary: 'Verify catalog image definitions against R2 objects and content (read-only)',
  input: z.strictObject(versionSelection).superRefine(requireOneVersionSelection),
  mutating: false,
  runtime: images('verify'),
  timeoutMs: 3_600_000,
});

export const imagesSyncContract = defineOperationContract({
  id: 'data.assets.images.sync',
  summary: 'Upload missing catalog image assets to R2 and update the image manifest',
  input: z.strictObject({
    ...versionSelection,
    force: switchFlag('Re-download and re-normalize matched sources'),
    apply: switchFlag('Upload to R2 and write the image manifest'),
  }).superRefine(requireOneVersionSelection),
  mutating: true,
  runtime: images('sync'),
  timeoutMs: 3_600_000,
});

export const imagesCleanContract = defineOperationContract({
  id: 'data.assets.images.clean',
  summary: 'Clean R2 images the current image manifest no longer references',
  input: z.strictObject({
    directory: z.string().min(1).optional()
      .describe('R2 prefix whose direct children are cleaned (default characters/images/v1)'),
    apply: switchFlag('Delete the unreferenced objects and verify the relisting'),
  }),
  mutating: true,
  runtime: images('clean'),
  timeoutMs: 600_000,
});
