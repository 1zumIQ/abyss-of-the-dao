import 'server-only';

import { WORKSHOP_UUID_PATTERN } from '@daoyuan/content/workshop-identity';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

/**
 * Who asked for a publish run. It selects nothing: every publish run projects
 * whatever is selected when it runs. It only tells the run's record apart, so
 * a scheduled run that had to publish shows as a request that went missing.
 */
const wikiPublicationOriginSchema = z.enum([
  /** A human save, restore, unpublish or republish. */
  'editor',
  /** A generation lane selected a group's documents. */
  'generation',
  /** The Registry applied a release publication, a yank, a withdrawal or a restoration. */
  'source_event',
  /** The builtin CLI selected Datasets. */
  'operator',
  /** The two-hour reconciliation. */
  'scheduled',
]);

export type WikiPublicationOrigin = z.infer<typeof wikiPublicationOriginSchema>;

const wikiTakedownEntrySchema = z.object({
  packageId: packageIdSchemaV1,
  /** The bare entry UUID. */
  entryId: z.string().regex(WORKSHOP_UUID_PATTERN),
});

export type WikiTakedownEntry = z.infer<typeof wikiTakedownEntrySchema>;

/**
 * The most packages a publish run names. A change that touches more asks for
 * a run that reads every package.
 */
export const WIKI_PUBLICATION_MAX_PACKAGES = 32;

/**
 * Input of the publication Workflow: the run's task. A publish run carries no
 * selection, only, when its requester knows them, the packages whose
 * selections it may have changed; without them, as in runs queued before
 * they existed, the run reads every package. A retention run carries nothing,
 * a takedown run the entry whose retained bytes it deletes. Queued instances
 * outlive a deployment, so this is a persisted lineage.
 */
export const wikiPublicationWorkflowInputCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.discriminatedUnion('task', [
    z.object({
      task: z.literal('publish'),
      origin: wikiPublicationOriginSchema,
      packageIds: z.array(packageIdSchemaV1).min(1).max(WIKI_PUBLICATION_MAX_PACKAGES).optional(),
    }),
    z.object({ task: z.literal('retain') }),
    z.object({ task: z.literal('takedown'), entry: wikiTakedownEntrySchema }),
  ]),
});

export type WikiPublicationWorkflowInput =
  ReturnType<typeof wikiPublicationWorkflowInputCodec.encode>['data'];

export type WikiPublicationTask = WikiPublicationWorkflowInput['task'];
