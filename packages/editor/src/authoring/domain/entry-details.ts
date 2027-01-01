import { reviewEntryChangeTransportSchema } from '@daoyuan/domain/content-diff';
import { workshopContentNameSchema } from '@daoyuan/domain/dymod/content-text';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, workshopEntryKindSchemaAt } from '@daoyuan/domain/entry-content';
import { entryIdSchema, packageVersionSchema } from '@daoyuan/domain/mod-content/primitives';
import { JSON_POINTER_PATTERN } from '@daoyuan/schema/json-pointer';
import * as z from 'zod';

import { draftRevisionShape } from '@daoyuan/editor/domain/contracts';

export const WORKSHOP_ENTRY_DETAILS_LIMITS = Object.freeze({
  entryIds: 100,
  fields: 16,
  /** A page closes before the entry that would pass this size, so only one entry alone can. */
  pageBytes: 64 * 1024,
});

const count = z.number().int().nonnegative().safe();

/** `fields` are JSON Pointers into an entry as comparisons address it, with its body under `/content`. */
export const workshopEntryDetailsRequestSchema = z.strictObject({
  entryIds: z.array(entryIdSchema).min(1).max(WORKSHOP_ENTRY_DETAILS_LIMITS.entryIds)
    .refine((entryIds) => new Set(entryIds).size === entryIds.length, 'Name each entry once')
    .optional(),
  fields: z.array(z.string().max(512).regex(JSON_POINTER_PATTERN)).max(WORKSHOP_ENTRY_DETAILS_LIMITS.fields).default([]),
  offset: count.default(0),
});
export type WorkshopEntryDetailsRequest = Readonly<z.output<typeof workshopEntryDetailsRequestSchema>>;

const fieldValuesSchema = z.record(z.string(), z.json());

const workshopEntryDetailSchema = z.object({
  entryId: entryIdSchema,
  type: workshopEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  operation: z.enum(['add', 'replace']),
  label: workshopContentNameSchema.nullable().describe("Name in the draft, or the target of a replacement. Null when the draft no longer has the entry."),
  change: reviewEntryChangeTransportSchema.nullable().describe("How the entry differs from the baseline release. Null when it does not."),
  saved: fieldValuesSchema.optional().describe("The requested fields of the saved draft entry. A field that the entry lacks is absent."),
  published: fieldValuesSchema.optional().describe("The requested fields that the baseline release has with another value."),
});
export type WorkshopEntryDetail = z.output<typeof workshopEntryDetailSchema>;

/** Current-only response. One page belongs to one Draft revision, which fixes the baseline too. */
export const workshopAuthoringEntryDetailsSchema = z.object({
  ...draftRevisionShape,
  baselineVersion: packageVersionSchema.nullable().describe("The published version the draft is compared with. Null before the first release."),
  total: count.describe("Entries in all pages."),
  entries: z.array(workshopEntryDetailSchema),
  nextOffset: count.nullable(),
  missingEntryIds: z.array(entryIdSchema).describe("Requested entries that neither the draft nor the baseline has."),
});
export type WorkshopAuthoringEntryDetails = z.output<typeof workshopAuthoringEntryDetailsSchema>;
