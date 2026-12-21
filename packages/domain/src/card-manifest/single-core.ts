import {
  installableWorkshopEntryKindSchemaAt,
  workshopEntryContentVersionSchema,
} from '@daoyuan/domain/entry-content';
import { dlcPackageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { builtinDlcOffers, DAOYUAN_CORE_ID } from '@daoyuan/content/workshop-identity';
import { cardCoreVersionSchema } from '@daoyuan/content/versioning/card-identity';
import { getCardManifestRegistration } from '@daoyuan/content/versioning/cards';
import { z } from 'zod';

import {
  addManagedRegexEntryIssues,
  builtinEntryIdSchema,
  cardComponentDescriptionSchema,
  cardComponentDisplayNameSchema,
  cardComponentIdSchema,
  cardManifestDataSchemaV1,
  cardManifestEnvelopeSchemaV1,
  cardSourceDescriptorSchemaV1,
  cardSourceIdKey,
  sourceBackedManagedEntryDefinitionSchemaV1,
  type CardManifestDataV1,
} from './contracts';

/**
 * The one fixed, required root the exact registered card supplies. It owns
 * the entries outside the optional built-in DLCs.
 */
export { DAOYUAN_CORE_ID };

export const CARD_MANIFEST_CURRENT_SCHEMA_VERSION = 2 as const;

/**
 * An Entry Group names a set of built-in entries a player browses and
 * switches together. It owns no content, carries no version or selection
 * state and is never a resolver node, dependency, conflict or replacement
 * target: reorganizing groups cannot change an installation. An entry may
 * belong to several groups, which all show its one native switch.
 */
export const cardEntryGroupSchemaV1 = z.strictObject({
  // Groups seeded from a shipped functional grouping keep that grouping's ID.
  id: cardComponentIdSchema,
  displayName: cardComponentDisplayNameSchema,
  description: cardComponentDescriptionSchema,
  memberEntryIds: z.array(builtinEntryIdSchema).min(1),
}).superRefine((group, context) => {
  const seen = new Set<string>();
  group.memberEntryIds.forEach((entryId, index) => {
    if (seen.has(entryId)) {
      context.addIssue({ code: 'custom', path: ['memberEntryIds', index], message: `Duplicate value: ${entryId}` });
    }
    seen.add(entryId);
  });
  if (group.id === DAOYUAN_CORE_ID) {
    context.addIssue({ code: 'custom', path: ['id'], message: 'An Entry Group cannot take the core ID' });
  }
});

const preinstalledDlcSchema = z.strictObject({
  packageId: dlcPackageIdSchemaV1,
  displayName: cardEntryGroupSchemaV1.shape.displayName,
  memberEntryIds: cardEntryGroupSchemaV1.shape.memberEntryIds,
});

const cardBuiltinEntrySchemaV2 = sourceBackedManagedEntryDefinitionSchemaV1
  .superRefine(addManagedRegexEntryIssues);

/**
 * CardManifest v2 records the physical entries of the distribution.
 * Logical core ownership excludes the entries of preinstalled packages.
 */
export const cardManifestDataSchemaV2 = z.strictObject({
  coreVersion: cardCoreVersionSchema,
  source: cardSourceDescriptorSchemaV1,
  contentVersion: workshopEntryContentVersionSchema.optional(),
  entries: z.array(cardBuiltinEntrySchemaV2),
  entryGroups: z.array(cardEntryGroupSchemaV1),
  preinstalledDlcs: z.array(preinstalledDlcSchema).min(1).optional(),
}).superRefine((manifest, context) => {
  if (getCardManifestRegistration(manifest.coreVersion)?.catalogVersion !== manifest.source.catalogVersion) {
    context.addIssue({
      code: 'custom',
      path: ['source', 'catalogVersion'],
      message: `CardManifest series does not register core ${manifest.coreVersion}`,
    });
  }
  const kinds = installableWorkshopEntryKindSchemaAt(manifest.contentVersion ?? 1);
  const entryIds = new Set<string>();
  const sourceOwners = new Map<string, string>();
  manifest.entries.forEach((entry, index) => {
    if (entryIds.has(entry.entryId)) {
      context.addIssue({
        code: 'custom',
        path: ['entries', index, 'entryId'],
        message: `Duplicate managed entry ID: ${entry.entryId}`,
      });
    }
    entryIds.add(entry.entryId);
    if (!kinds.safeParse(entry.kind).success) {
      context.addIssue({
        code: 'custom',
        path: ['entries', index, 'kind'],
        message: 'Entry kind is not admitted by the manifest entry-content version',
      });
    }
    const sourceKey = cardSourceIdKey(entry.sourceBinding.sourceType, entry.sourceBinding.sourceId);
    const existing = sourceOwners.get(sourceKey);
    if (existing !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['entries', index, 'sourceBinding', 'sourceId'],
        message: `Source entry already has stable identity ${existing}`,
      });
    }
    sourceOwners.set(sourceKey, entry.entryId);
  });
  if (manifest.preinstalledDlcs) {
    const available = new Set(manifest.entries.filter(entry => entry.sourceBinding.sourceType === 'worldbook' || entry.sourceBinding.sourceType === 'regex')
      .map(entry => entry.entryId));
    const packages = new Set<string>();
    manifest.preinstalledDlcs.forEach(({ packageId, memberEntryIds }, index) => {
      if (packages.has(packageId)) {
        context.addIssue({ code: 'custom', path: ['preinstalledDlcs', index, 'packageId'], message: 'Duplicate built-in DLC' });
      }
      packages.add(packageId);
      memberEntryIds.forEach((entryId, member) => {
        if (!available.delete(entryId)) {
          context.addIssue({
            code: 'custom', path: ['preinstalledDlcs', index, 'memberEntryIds', member],
            message: 'Expected a unique primary worldbook, character or Regex entry',
          });
        }
      });
    });
  }
  const groupIds = new Set<string>();
  manifest.entryGroups.forEach((group, groupIndex) => {
    if (groupIds.has(group.id)) {
      context.addIssue({
        code: 'custom',
        path: ['entryGroups', groupIndex, 'id'],
        message: `Duplicate Entry Group ID: ${group.id}`,
      });
    }
    groupIds.add(group.id);
    group.memberEntryIds.forEach((entryId, memberIndex) => {
      if (!entryIds.has(entryId)) {
        context.addIssue({
          code: 'custom',
          path: ['entryGroups', groupIndex, 'memberEntryIds', memberIndex],
          message: `Unknown managed entry: ${entryId}`,
        });
      }
    });
  });
});

export const cardManifestEnvelopeSchemaV2 = z.strictObject({
  schemaVersion: z.literal(CARD_MANIFEST_CURRENT_SCHEMA_VERSION),
  data: cardManifestDataSchemaV2,
});

/**
 * Every CardManifest a reader may meet, exactly as published. Its bytes and
 * hash are the manifest's identity and never change: installed Ledgers, plans
 * and signed Indexes name them. Shipped v1 manifests stay v1.
 */
export const persistedCardManifestEnvelopeSchema = z.discriminatedUnion('schemaVersion', [
  cardManifestEnvelopeSchemaV1,
  cardManifestEnvelopeSchemaV2,
]);

export type CardEntryGroup = z.infer<typeof cardEntryGroupSchemaV1>;
export type CardBuiltinEntry = z.infer<typeof cardBuiltinEntrySchemaV2>;
/** The active model of one exact card: the single core, its entries and its Entry Groups. */
export type CardManifestData = z.infer<typeof cardManifestDataSchemaV2>;
export type CardManifestEnvelopeV2 = z.infer<typeof cardManifestEnvelopeSchemaV2>;
export type PersistedCardManifestEnvelope = z.infer<typeof persistedCardManifestEnvelopeSchema>;
export type PublishedCardManifest = PersistedCardManifestEnvelope['data'];
export const publishedCardManifestSchema = z.union([cardManifestDataSchemaV1, cardManifestDataSchemaV2]);

/** Recover the published envelope of an already decoded Registry card. */
export function publishedCardEnvelope(data: PublishedCardManifest): PersistedCardManifestEnvelope {
  return 'entryGroups' in data ? { schemaVersion: 2, data } : { schemaVersion: 1, data };
}

/**
 * Reads a shipped v1 manifest as the single core. Each v1 component other
 * than the core seeds an Entry Group of its source-backed members, keeping its
 * ID, name and description. Component dependencies, conflicts and the
 * required flag have no successor: only the core and packages take part in
 * resolution. Build-generated Workshop Regex were alternative bodies of
 * source Regex; the official character-pool DLC now patches those source
 * Regex in place, so the generated entries and their component disappear.
 * A card that offers built-in DLCs gains those whose members it carries;
 * they never feed its hash.
 */
function cardCoreFromManifestV1(manifest: CardManifestDataV1): CardManifestData {
  const entries = manifest.entries.filter(
    (entry): entry is CardBuiltinEntry => entry.provenance === 'source-backed',
  );
  const builtinEntryIds = new Set(entries.map(({ entryId }) => entryId));
  const preinstalledDlcs = cardPreinstalledDlcs(manifest.coreVersion, builtinEntryIds);
  return {
    coreVersion: manifest.coreVersion,
    source: manifest.source,
    ...(manifest.contentVersion === undefined ? {} : { contentVersion: manifest.contentVersion }),
    entries,
    entryGroups: manifest.components.flatMap((component) => {
      const memberEntryIds = component.memberEntryIds.filter((entryId) => builtinEntryIds.has(entryId));
      return component.id === DAOYUAN_CORE_ID || memberEntryIds.length === 0
        ? []
        : [{
            id: component.id,
            displayName: component.displayName,
            description: component.description,
            memberEntryIds,
          }];
    }),
    ...(preinstalledDlcs.length && { preinstalledDlcs }),
  };
}

/**
 * The built-in DLCs a card offers, as its manifest lists them, among the
 * entries it carries. For a registered manifest every offered DLC is complete
 * by generation; integrity validation also normalizes unregistered v1
 * manifests, which may lack members, so this checks the manifest at hand.
 */
export function cardPreinstalledDlcs(coreVersion: string, entryIds: ReadonlySet<string>, regexes?: Parameters<typeof builtinDlcOffers>[1]) {
  return builtinDlcOffers(coreVersion, regexes).flatMap(({ packageId, displayName, memberEntryIds }) => (
    memberEntryIds.every(entryId => entryIds.has(entryId)) ? [{ packageId, displayName, memberEntryIds: [...memberEntryIds] }] : []
  ));
}

/**
 * The single-core model of a verified manifest. Call only after the published
 * envelope was decoded and, where an identity is claimed, its hash checked:
 * normalization never feeds a hash and is never written back.
 */
export function normalizeCardManifest(envelope: PersistedCardManifestEnvelope): CardManifestData {
  return envelope.schemaVersion === CARD_MANIFEST_CURRENT_SCHEMA_VERSION
    ? envelope.data
    : cardCoreFromManifestV1(envelope.data);
}

/** Decodes a published manifest of any version, keeping it exactly as published. */
export function decodePersistedCardManifest(input: unknown): PersistedCardManifestEnvelope {
  return persistedCardManifestEnvelopeSchema.parse(input);
}

export function cardEntryOwner(card: Pick<CardManifestData, 'preinstalledDlcs'>, entryId: string): string {
  return card.preinstalledDlcs?.find(dlc => dlc.memberEntryIds.includes(entryId))?.packageId ?? DAOYUAN_CORE_ID;
}

/** The Entry Groups an entry belongs to, in manifest order. */
export function cardEntryGroupsOf(manifest: CardManifestData, entryId: string): readonly CardEntryGroup[] {
  return manifest.entryGroups.filter(({ memberEntryIds }) => memberEntryIds.includes(entryId));
}
