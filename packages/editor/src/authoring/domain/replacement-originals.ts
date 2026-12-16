import { z } from 'zod';

import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryKindSchemaAt,
  workshopPatchedEntryContentSchemaAt,
} from '@daoyuan/domain/entry-content';
import { workshopEntryPatchTargetSchema, type WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';

const kindSchema = workshopEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);

/** An owner a replacement can target: `daoyuan.core` or a package, by ID. */
const replacementOwnerIdSchema = workshopEntryPatchTargetSchema.shape.packageId;

/** Which exact original the editor opens: one entry of one owner version. */
export const workshopReplacementOriginalQuerySchemaV1 = z.strictObject({
  packageId: replacementOwnerIdSchema,
  entryId: workshopEntryPatchTargetSchema.shape.entryId,
  ownerVersion: packageVersionSchema,
});
export type WorkshopReplacementOriginalQueryV1 = z.infer<typeof workshopReplacementOriginalQuerySchemaV1>;

/** Which owner version's entries a replacement may choose from. */
export const workshopReplacementTargetsQuerySchemaV1 = z.strictObject({
  ownerId: replacementOwnerIdSchema,
  ownerVersion: packageVersionSchema,
});
export type WorkshopReplacementTargetsQueryV1 = z.infer<typeof workshopReplacementTargetsQuerySchemaV1>;

const patchJsonSchema = z.custom<WorkshopEntryPatchJson>((value) => value !== undefined);

/**
 * The exact published original of one target at one owner version, as
 * normalized Entry Content of its kind: the registered card source for a
 * built-in entry, the verified release content for a package entry. The editor
 * opens it in the ordinary form of its type and generates the patch against it.
 * First-party page projection, current-only V1.
 */
export const workshopReplacementOriginalSchemaV1 = z.object({
  target: workshopEntryPatchTargetSchema,
  ownerVersion: packageVersionSchema,
  kind: kindSchema,
  content: patchJsonSchema,
}).superRefine((original, context) => {
  const parsed = workshopPatchedEntryContentSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, original.kind, 'published')
    .safeParse(original.content);
  if (!parsed.success) {
    context.addIssue({ code: 'custom', path: ['content'], message: 'The original is not published content of its kind' });
  }
});
export type WorkshopReplacementOriginalV1 = z.infer<typeof workshopReplacementOriginalSchemaV1>;

/** The additions of one exact owner version that a replacement may target. Current-only V1. */
export const workshopReplacementTargetListSchemaV1 = z.object({
  ownerId: replacementOwnerIdSchema,
  ownerVersion: packageVersionSchema,
  entries: z.array(z.object({
    entryId: workshopEntryPatchTargetSchema.shape.entryId,
    kind: kindSchema,
    label: z.string().max(1_000),
  })),
});
export type WorkshopReplacementTargetListV1 = z.infer<typeof workshopReplacementTargetListSchemaV1>;
