import { workshopContentNameSchema } from '@daoyuan/domain/dymod/content-text';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, workshopEntryKindSchemaAt } from '@daoyuan/domain/entry-content';
import { workshopEntryPatchTargetSchema } from '@daoyuan/domain/entry-patch';
import { entryIdSchema, packageVersionSchema } from '@daoyuan/domain/mod-content/primitives';
import { validationRuleFindingSchemaV1 } from '@daoyuan/rules/findings';
import * as z from 'zod';

import { draftRevisionShape } from '@daoyuan/editor/domain/contracts';

/** Overlaps that one preview lists. Every shared key of every pair would grow with the square of the entries. */
export const WORKSHOP_UPDATE_OVERLAP_LIMIT = 500;

/** The entry fields that overlaps compare, as entry comparisons and edits address them. */
export const WORKSHOP_OVERLAP_POINTERS = {
  text: '/content/worldbook/content',
  keys: '/content/worldbook/keys',
} as const;

const count = z.number().int().nonnegative().safe();

/**
 * What an update does to an entry of an existing install. `stays-on` and
 * `stays-off` are entries that keep their ID while the default changes, so an
 * install that never touched the switch differs from a new one.
 */
export const workshopUpdateOutcomeSchema = z.enum(['stays-on', 'stays-off', 'removed', 'added']);
export type WorkshopUpdateOutcome = z.output<typeof workshopUpdateOutcomeSchema>;

const updatedEntrySchema = z.object({
  entryId: entryIdSchema,
  type: workshopEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  label: workshopContentNameSchema,
  outcome: workshopUpdateOutcomeSchema,
  publishedDefault: z.boolean().nullable().describe("Null for an entry that the published version does not have."),
  draftDefault: z.boolean().nullable().describe("Null for an entry that the draft removes."),
});

const overlapSchema = z.object({
  entryId: entryIdSchema.describe("The entry that keeps its ID."),
  label: workshopContentNameSchema,
  replacementId: entryIdSchema.describe("The replacement in this draft."),
  replacementLabel: z.string().describe("Name of the replaced entry after the edits."),
  target: workshopEntryPatchTargetSchema.describe("The entry it replaces."),
  fields: z.array(z.enum(Object.values(WORKSHOP_OVERLAP_POINTERS))).describe(
    "Where both match: the whole text, or at least one trigger key.",
  ),
  sharedKeys: z.array(z.string()),
});
export type WorkshopUpdateOverlap = z.output<typeof overlapSchema>;

/**
 * Current-only response: what the saved Draft does to new and to existing
 * installs. Installs are simulated from published defaults; no player's
 * switches are read.
 */
export const workshopDraftUpdatePreviewSchema = z.object({
  ...draftRevisionShape,
  version: z.string().describe("The draft's version as saved."),
  baselineVersion: packageVersionSchema.nullable().describe("The published version that installs update from. Null before the first release."),
  /** Entries of the Draft that an install can switch. Replacements follow the entry they replace. */
  additions: count.describe("Entries this draft adds. Replacements have no switch of their own."),
  enabled: z.object({
    newInstall: count,
    update: z.object({
      publishedDefaults: count.describe("Simulated: the player kept every default of the published version."),
      allOff: count.describe("Simulated: the player turned every entry off."),
      unreadable: count.describe("Simulated: the installed switches cannot be read, so new defaults apply."),
    }).nullable().describe("Null before the first release."),
  }).describe("How many of the additions are on afterwards."),
  entries: z.array(updatedEntrySchema).describe("Entries that differ between a new install and an update, or that only one version has."),
  owners: z.array(z.object({ ownerId: z.string(), version: packageVersionSchema })).describe(
    "The exact versions whose entries the replacements were applied to.",
  ),
  overlaps: z.array(overlapSchema),
  overlapsTruncated: z.boolean(),
  unchecked: z.array(z.object({
    entryId: entryIdSchema,
    target: workshopEntryPatchTargetSchema,
    reasons: z.array(validationRuleFindingSchemaV1.pick({ code: true, message: true })).describe(
      "Empty when the version range of the dependency is invalid.",
    ),
  })).describe("Replacements whose content could not be determined, so their overlaps are unknown."),
});
export type WorkshopDraftUpdatePreview = z.output<typeof workshopDraftUpdatePreviewSchema>;

/** How many entries have each outcome, for the summary of the page and the tool. */
export function countUpdateOutcomes(entries: WorkshopDraftUpdatePreview['entries']): Record<WorkshopUpdateOutcome, number> {
  const counts = { 'stays-on': 0, 'stays-off': 0, removed: 0, added: 0 };
  for (const { outcome } of entries) counts[outcome] += 1;
  return counts;
}
