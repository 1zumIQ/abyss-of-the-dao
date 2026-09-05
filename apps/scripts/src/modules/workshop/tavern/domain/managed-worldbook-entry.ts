import { workshopTavernSnapshotWorldbookEntrySchemaV2 } from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import type { WorkshopTavernHostWorldbookEntry } from './durable-state';

export const WORKSHOP_TAVERN_ENTRY_EXTRA_KEY = 'daoyuanWorkshopEntry' as const;

const identityFields = workshopTavernSnapshotWorldbookEntrySchemaV2
  .shape.managed.unwrap().shape;
const managedWorldbookIdentitySchema = z.object({
  ...identityFields,
  packageId: identityFields.packageId.refine(
    (value) => value.startsWith('mod:') || value.startsWith('dlc:'),
  ),
  kind: z.enum(['worldbook', 'character']),
});

export const workshopTavernEntryIdentityCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: managedWorldbookIdentitySchema,
});

export type WorkshopTavernWorldbookEntryIdentity = z.infer<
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
  const packageType = identity.packageId.startsWith('mod:') ? 'MOD' : 'DLC';
  return `[${packageType}][${packageDisplayName}][${identity.version}][${displayName}]`;
}
