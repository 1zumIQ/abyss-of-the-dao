import {
  cardCoreVersionSchema,
  sourceContentHashSchema,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WorkshopCardManifestAdministrationSchemaVersion = 1 as const;

const sourceNameSchema = z.string().min(1).max(256);

const sourceSchema = z.object({
  catalogVersion: z.string().min(1).max(32),
  formalName: sourceNameSchema,
  aliases: z.array(sourceNameSchema),
  contentHash: sourceContentHashSchema,
});

const manifestSummarySchema = z.object({
  coreVersion: cardCoreVersionSchema,
  cardManifestHash: sourceContentHashSchema,
  source: sourceSchema,
  componentCount: z.number().int().nonnegative().safe(),
  entryCount: z.number().int().nonnegative().safe(),
});

const dependencySchema = z.object({
  targetId: z.string().min(1).max(512),
  range: z.string().min(1).max(256),
});

const sourceBindingSchema = z.object({
  sourceType: z.enum(['worldbook', 'regex']),
  sourceId: z.union([
    z.number().int().nonnegative(),
    z.string().min(1).max(128),
  ]),
  sourceName: z.string().min(1).max(512),
  contentHash: sourceContentHashSchema,
});

const entrySchema = z.object({
  entryId: z.string().min(1).max(512),
  kind: z.enum(['worldbook', 'character', 'regex']),
  defaultEnabled: z.boolean(),
  sourceBinding: sourceBindingSchema,
});

const componentSchema = z.object({
  id: z.string().min(1).max(512),
  displayName: z.string().min(1).max(256),
  description: z.string().max(2_000),
  required: z.boolean(),
  dependencies: z.array(dependencySchema),
  conflicts: z.array(dependencySchema),
  entries: z.array(entrySchema),
});

export const cardManifestAdministrationViewSchemaV1 = z.object({
  schemaVersion: z.literal(1),
  items: z.array(manifestSummarySchema).min(1),
  selected: manifestSummarySchema.extend({
    validation: z.literal('loader-and-codec-valid'),
    components: z.array(componentSchema),
  }),
});

const currentCardManifestAdministrationResponseSchemaV1 = createEnvelopeSchema(
  WorkshopCardManifestAdministrationSchemaVersion,
  cardManifestAdministrationViewSchemaV1,
);

/**
 * The flat view is the pre-SWR RSC boundary. The HTTP writer only emits the
 * current Envelope, while the browser reader can normalize either shape.
 */
export const cardManifestAdministrationResponseCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: WorkshopCardManifestAdministrationSchemaVersion,
    dataSchema: cardManifestAdministrationViewSchemaV1,
    persistedSchema: z.union([
      currentCardManifestAdministrationResponseSchemaV1,
      cardManifestAdministrationViewSchemaV1,
    ]),
    migrate: (persisted) => (
      'data' in persisted ? persisted.data : persisted
    ),
  });

export const cardManifestAdministrationResponseSchemaV1 =
  cardManifestAdministrationResponseCodec.currentSchema;

export type CardManifestAdministrationViewV1 = z.infer<
  typeof cardManifestAdministrationViewSchemaV1
>;
