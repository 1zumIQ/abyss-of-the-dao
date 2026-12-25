import { workshopEntityEntryKindSchemaAt } from '@daoyuan/domain/entry-content';
import { workshopTavernSnapshotWorldbookEntrySchemaV2 } from '@daoyuan/domain/tavern';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';
import { workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';

import {
  WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY,
  WORKSHOP_TAVERN_EXTRA_KEY,
  type WorkshopTavernHostWorldbookEntry,
} from './durable-state';

export const WORKSHOP_TAVERN_ENTRY_EXTRA_KEY = 'daoyuanWorkshopEntry' as const;

/** Capture and whole-book replacement agree on which entry metadata Workshop owns. */
export const WORKSHOP_TAVERN_WORLD_BOOK_EXTRA_KEYS = Object.freeze([
  WORKSHOP_TAVERN_ENTRY_EXTRA_KEY,
  WORKSHOP_TAVERN_EXTRA_KEY,
  WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY,
]);

// These Helper fields keep their native names in both directions. Older
// Helper-facing callers can omit them, as can older persisted books.
export function worldbookImplicitFields(raw: Readonly<Record<string, unknown>>) {
  return {
    outletName: raw.outletName ?? '',
    group: raw.group ?? '',
    groupOverride: raw.groupOverride ?? false,
    groupWeight: raw.groupWeight ?? 100,
    useGroupScoring: raw.useGroupScoring ?? null,
    matchWholeWords: raw.matchWholeWords ?? null,
    caseSensitive: raw.caseSensitive ?? null,
    automationId: raw.automationId ?? '',
    matchPersonaDescription: raw.matchPersonaDescription ?? false,
    matchCharacterDescription: raw.matchCharacterDescription ?? false,
    matchCharacterPersonality: raw.matchCharacterPersonality ?? false,
    matchCharacterDepthPrompt: raw.matchCharacterDepthPrompt ?? false,
    matchScenario: raw.matchScenario ?? false,
    matchCreatorNotes: raw.matchCreatorNotes ?? false,
    triggers: raw.triggers ?? [],
    ignoreBudget: raw.ignoreBudget ?? false,
  };
}

const identityFields = workshopTavernSnapshotWorldbookEntrySchemaV2
  .shape.managed.unwrap().shape;
const managedWorldbookIdentitySchema = z.object({
  ...identityFields,
  packageId: identityFields.packageId.refine(
    (value) => workshopPackageTypeOf(value) !== undefined,
  ),
  // The snapshot V1 managed identity names entry-content 1 kinds; a Worldbook entry carries an entity kind.
  kind: workshopEntityEntryKindSchemaAt(1),
});

export const workshopTavernEntryIdentityCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: managedWorldbookIdentitySchema,
});

type WorkshopTavernWorldbookEntryIdentity = z.infer<
  typeof managedWorldbookIdentitySchema
>;

export function inspectWorkshopTavernEntryIdentity(
  entry: WorkshopTavernHostWorldbookEntry,
): Readonly<{ status: 'missing' | 'invalid' }>
  | Readonly<{ status: 'valid'; identity: WorkshopTavernWorldbookEntryIdentity }> {
  if (!entry.extra || !Object.hasOwn(entry.extra, WORKSHOP_TAVERN_ENTRY_EXTRA_KEY)) {
    return { status: 'missing' };
  }
  const decoded = workshopTavernEntryIdentityCodec.safeDecode(
    entry.extra[WORKSHOP_TAVERN_ENTRY_EXTRA_KEY],
  );
  return decoded.success
    ? { status: 'valid', identity: decoded.data.data }
    : { status: 'invalid' };
}

export function formatWorkshopTavernWorldbookEntryName(
  identity: WorkshopTavernWorldbookEntryIdentity,
  packageDisplayName: string,
  displayName: string,
): string {
  const packageType = workshopPackageTypeOf(identity.packageId);
  if (packageType === undefined) throw new TypeError('Expected a decoded Workshop entry identity');
  return `[${packageType.toUpperCase()}][${packageDisplayName}][${identity.version}][${displayName}]`;
}
