import { switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

import { defineOperationContract, inProvision } from '../../kernel/operation';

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
