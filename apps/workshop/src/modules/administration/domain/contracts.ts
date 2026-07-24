import { z } from 'zod';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';

export const WorkshopCardManifestAdministrationSchemaVersion = 1 as const;

const sha256Schema = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const sourceSchema = z.strictObject({
  catalogVersion: z.string().min(1).max(32),
  formalName: z.string().min(1).max(256),
  aliases: z.array(z.string().min(1).max(256)),
  contentHash: sha256Schema,
});

const manifestSummarySchema = z.strictObject({
  coreVersion: z.string().min(1).max(32),
  cardManifestHash: sha256Schema,
  source: sourceSchema,
  componentCount: z.number().int().nonnegative().safe(),
  entryCount: z.number().int().nonnegative().safe(),
});

const dependencySchema = z.strictObject({
  targetId: z.string().min(1).max(512),
  range: z.string().min(1).max(256),
});

const entrySchema = z.strictObject({
  entryId: z.string().min(1).max(512),
  kind: z.enum(['worldbook', 'character', 'regex']),
  defaultEnabled: z.boolean(),
  sourceBinding: z.strictObject({
    sourceType: z.enum(['worldbook', 'regex']),
    sourceId: z.union([z.number().int().nonnegative(), z.string().min(1).max(128)]),
    sourceName: z.string().min(1).max(512),
    contentHash: sha256Schema,
  }),
});

const componentSchema = z.strictObject({
  id: z.string().min(1).max(512),
  displayName: z.string().min(1).max(256),
  description: z.string().max(2_000),
  required: z.boolean(),
  dependencies: z.array(dependencySchema),
  conflicts: z.array(dependencySchema),
  entries: z.array(entrySchema),
});

export const cardManifestAdministrationViewSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  items: z.array(manifestSummarySchema).min(1),
  selected: manifestSummarySchema.extend({
    validation: z.literal('loader-and-codec-valid'),
    components: z.array(componentSchema),
  }),
});

export const cardManifestAdministrationResponseSchemaV1 =
  createEnvelopeSchema(
    WorkshopCardManifestAdministrationSchemaVersion,
    cardManifestAdministrationViewSchemaV1,
  );

export type CardManifestAdministrationViewV1 = z.infer<
  typeof cardManifestAdministrationViewSchemaV1
>;
