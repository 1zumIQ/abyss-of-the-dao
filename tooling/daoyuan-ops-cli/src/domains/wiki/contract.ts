import { switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { WORKSHOP_PACKAGE_ID_PATTERN, WORKSHOP_UUID_PATTERN } from '@daoyuan/content/workshop-identity';
import * as z from 'zod';

import { defineOperationContract, inCli, inProvision } from '../../kernel/operation';

/** A Workshop entry as the Wiki names it: the bare UUID. */
const entryIdSchema = z.string().regex(WORKSHOP_UUID_PATTERN);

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

export const wikiExportReferencesContract = defineOperationContract({
  id: 'wiki.export-references',
  summary: 'Write the builtin reference tree of this checkout into a Wiki SDK checkout (local only)',
  input: z.strictObject({
    out: z.string().min(1).optional()
      .describe('Wiki SDK checkout, relative to the repository root (default: third-party/daoyuan-wiki-sdk)'),
  }),
  mutating: false,
  // The tree is rendered from the Datasets @daoyuan/data produces, in the Workshop server graph.
  runsIn: inProvision('wikiPublication'),
  timeoutMs: 900_000,
});

export const wikiGenerateContract = defineOperationContract({
  id: 'wiki.generate',
  summary: 'Plan the Wiki generation runs of a Workshop package; with --apply, start them',
  input: z.strictObject({
    target: targetSchema,
    package: z.string().min(1).describe('Workshop package ID'),
    entry: z.array(entryIdSchema).optional()
      .describe('Entry ID to write; repeat for several (default: every entry the automatic rule would write)'),
    clientRequestId: z.uuidv7().optional().describe('Reuse this ID to retry the same applied generation command'),
    apply: switchFlag('Start the runs: one Agent and one Workflow per lane'),
  }),
  mutating: true,
  // One authenticated call to the target's Workshop, which starts the Agents; nothing runs locally.
  runsIn: inCli(),
  timeoutMs: 120_000,
});

export const wikiTakedownContract = defineOperationContract({
  id: 'wiki.takedown',
  summary: 'Report whether the public catalog lists a Workshop entry; with --apply, start the run that deletes its retained bytes from KV',
  input: z.strictObject({
    target: targetSchema,
    package: z.string().regex(WORKSHOP_PACKAGE_ID_PATTERN).describe('Workshop package ID'),
    entry: entryIdSchema.describe('Entry ID'),
    apply: switchFlag('Start the takedown run of the publication Workflow'),
  }),
  mutating: true,
  // The namespace and Workflow come from the Workshop's wrangler.jsonc; the run deletes inside the Workflow.
  runsIn: inProvision('wikiPublication'),
  timeoutMs: 600_000,
});
