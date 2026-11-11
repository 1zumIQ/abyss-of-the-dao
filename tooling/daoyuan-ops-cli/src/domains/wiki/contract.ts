import { switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

import { defineOperationContract, inCli, inProvision } from '../../kernel/operation';

/** Builtin Wiki Dataset publication; contracts only, so `--help` loads no Dataset code. */
export const wikiPublishContract = defineOperationContract({
  id: 'wiki.publish',
  summary: 'Plan builtin Wiki Datasets against their selections; with --apply, upload, select and start publication',
  input: z.strictObject({
    target: targetSchema,
    apply: switchFlag('Upload the resources to KV, select the Datasets and start the publication Workflow'),
  }),
  mutating: true,
  // Production reads the Workshop database and wrangler.jsonc; the Dataset bytes come from @daoyuan/data.
  runsIn: inProvision('wikiPublication'),
  timeoutMs: 1_800_000,
});

export const wikiStatusContract = defineOperationContract({
  id: 'wiki.status',
  summary: 'Compare produced, selected and published builtin Wiki Datasets (read-only)',
  input: z.strictObject({ target: targetSchema }),
  mutating: false,
  runsIn: inProvision('wikiPublication'),
  timeoutMs: 600_000,
});

export const wikiImagesContract = defineOperationContract({
  id: 'wiki.images',
  summary: 'Report the complete Wiki images of a Workshop release; with --apply, prepare their missing OG derivatives',
  input: z.strictObject({
    target: targetSchema,
    package: z.string().min(1).describe('Workshop package ID'),
    version: z.string().min(1).describe('Release version'),
    apply: switchFlag('Derive and store the missing OG images'),
  }),
  mutating: true,
  // One authenticated call per batch to the target's Workshop; nothing runs locally.
  runsIn: inCli(),
  timeoutMs: 900_000,
});
