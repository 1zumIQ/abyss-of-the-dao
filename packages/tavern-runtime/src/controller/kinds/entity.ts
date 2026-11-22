import {
  observableWorkshopTavernWorldbookSecondaryKeys,
  workshopTavernWorldbookEntrySchemaV2,
} from '@daoyuan/domain/tavern';
import type { ImageV2 } from '@daoyuan/content/images';
import { isWorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';
import { projectWorkshopDymodWorldbookToTavernV2 } from '@daoyuan/rules/tavern-projection';
import { resolveWorkshopTavernMarkerSourceEntryV1 } from '@daoyuan/rules/tavern-apply';

import {
  WORKSHOP_TAVERN_ENTRY_EXTRA_KEY,
  formatWorkshopTavernWorldbookEntryName,
  workshopTavernEntryIdentityCodec,
  type WorkshopTavernHostWorldbookEntry,
} from '../../domain';
import {
  entryKey,
  nextFreeUid,
  targetMaterializationFailure,
} from '../support';
import type { LedgerInventoryEntry, TavernRuntimeEntryKind, TavernRuntimeKind } from './behavior';

function assertWritableWorldbookTarget(
  entry: WorkshopTavernHostWorldbookEntry,
): void {
  const projection: Record<string, unknown> = { ...entry };
  delete projection.extra;
  if (!workshopTavernWorldbookEntrySchemaV2.safeParse(projection).success) {
    targetMaterializationFailure(
      'worldbook',
      'target-worldbook-entry-not-writable',
      'Target Worldbook entry cannot be written exactly',
    );
  }
}

/**
 * The target reuses Ledger metadata only when Workshop omitted signed
 * evidence, so this can check presence but not the signed values. Local
 * Preview omits that evidence only after installedReleaseMetadataIsReusable
 * (Workshop local-preview/worker/tavern-apply-plan.ts) proves the Ledger
 * metadata equals the signed ReleaseDocument; the two differ on purpose.
 */
function exactReusableEntityMetadata(
  entry: LedgerInventoryEntry,
): entry is Extract<typeof entry, { kind: WorkshopEntityEntryKind }>
    & Readonly<{ displayName: string; images: readonly ImageV2[] }> {
  const entity = ledgerWorldbookEntry(entry);
  return entity !== null
    && entity.displayName !== null
    && entity.images !== null;
}

/**
 * Worldbook and character entries are managed Worldbook entries, located by
 * their identity metadata or marker, that carry the entity metadata.
 */
export function entityTavernRuntimeKind(): TavernRuntimeEntryKind<WorkshopEntityEntryKind> {
  return {
    scope: 'worldbook',
    ledgerSource({ capture, managedEntries, claimedWorldbookEntries, worldbookEntries }, { pkg, entry, identity }) {
      const current = managedEntries.worldbooks.get(
        entryKey(pkg.release.packageId, entry.entryId),
      ) ?? null;
      if (current === null || current.enabled !== entry.enabled) {
        targetMaterializationFailure(
          'worldbook',
          'source-worldbook-ledger-mismatch',
          'Plan source Worldbook does not match the captured ledger',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        );
      }
      const physicalKey = `${capture.managedWorldbook!.name}\u0000${current.uid}`;
      if (claimedWorldbookEntries.has(physicalKey)) {
        throw new TypeError('Plan source Worldbook identity is duplicated');
      }
      claimedWorldbookEntries.add(physicalKey);
      worldbookEntries.push({ identity, entry: current });
    },
    markerSource(context, { pkg, verified, entry, signed, identity }) {
      const { capture, managedWorldbookEntries, claimedWorldbookEntries, worldbookEntries } = context;
      const result = resolveWorkshopTavernMarkerSourceEntryV1({
        release: pkg.release,
        package: verified.material.package,
        entryId: entry.entryId,
        signed,
        observedRegexes: capture.state.regexes,
        observedWorldbookEntries: managedWorldbookEntries,
      });
      const current = result.status === 'exact' && result.kind === 'worldbook'
        ? result.entry
        : undefined;
      const physicalKey = current === undefined
        ? ''
        : `${capture.managedWorldbook?.name}\u0000${current.uid}`;
      if (
        current === undefined
        || current.enabled !== entry.enabled
        || claimedWorldbookEntries.has(physicalKey)
      ) {
        targetMaterializationFailure(
          'worldbook',
          'source-marker-worldbook-mismatch',
          'Plan source marker Worldbook is not exact',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        );
      }
      claimedWorldbookEntries.add(physicalKey);
      worldbookEntries.push({ identity, entry: current });
      return {
        entryId: entry.entryId,
        kind: signed.kind,
        displayName: signed.content.displayName,
        images: signed.content.images,
        ...(signed.kind === 'character' && signed.content.injection !== undefined && { injection: signed.content.injection }),
      };
    },
    target(context, { pkg, packageDisplayName, entry, identity, sourceKey, sourceInventoryEntry, signed }) {
      const { sourceWorldbooks, usedUids, worldbookEntries } = context;
      const current = sourceWorldbooks.get(sourceKey)?.entry ?? null;
      if (
        entry.body.mode === 'preserve-current'
        && (current === null || sourceInventoryEntry?.kind !== entry.kind)
      ) {
        targetMaterializationFailure(
          'worldbook',
          'preserved-worldbook-unavailable',
          'Preserved target Worldbook is unavailable from source',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        );
      }
      if (signed !== undefined && signed.kind !== entry.kind) {
        throw new TypeError('Verified target Worldbook has the wrong kind');
      }
      const reusableMetadata = sourceInventoryEntry !== undefined
        && exactReusableEntityMetadata(sourceInventoryEntry)
        ? sourceInventoryEntry
        : null;
      if (signed === undefined && reusableMetadata === null) {
        throw new TypeError('Reusable target entity metadata is unavailable');
      }
      const displayName = signed !== undefined
        ? signed.content.displayName
        : reusableMetadata!.displayName;
      const images = (signed !== undefined
        ? signed.content.images
        : reusableMetadata!.images).map((image) => ({
          ...image,
          tags: [...image.tags],
        }));
      const injection = signed === undefined
        ? (reusableMetadata?.kind === 'character' ? reusableMetadata.injection : undefined)
        : (signed.kind === 'character' ? signed.content.injection : undefined);
      const uid = current?.uid ?? nextFreeUid(usedUids);
      const entryIdentity = workshopTavernEntryIdentityCodec.encode({
        ...identity,
        kind: entry.kind,
      });
      const name = formatWorkshopTavernWorldbookEntryName(
        entryIdentity.data,
        packageDisplayName,
        displayName,
      );
      const target = entry.body.mode === 'preserve-current'
        ? {
            ...current!,
            // The preserved body is written back through the Helper ABI, which
            // keeps only the secondary keys its strategy can observe.
            strategy: {
              ...current!.strategy,
              keysSecondary: {
                ...current!.strategy.keysSecondary,
                keys: [...observableWorkshopTavernWorldbookSecondaryKeys(
                  current!.strategy.type,
                  current!.strategy.keysSecondary.keys,
                )],
              },
            },
            name,
            uid,
            enabled: entry.enabled,
          }
        : signed !== undefined
          ? {
              ...projectWorkshopDymodWorldbookToTavernV2(
                signed.content.worldbook,
                name,
                entry.enabled,
              ),
              uid,
            }
          : targetMaterializationFailure(
              'worldbook',
              'signed-worldbook-body-unavailable',
              'Signed target Worldbook body is unavailable',
              { packageId: pkg.release.packageId, entryId: entry.entryId },
            );
      const managedTarget = {
        ...target,
        extra: {
          ...target.extra,
          [WORKSHOP_TAVERN_ENTRY_EXTRA_KEY]: entryIdentity,
        },
      };
      assertWritableWorldbookTarget(managedTarget);
      worldbookEntries.push({ identity, entry: managedTarget });
      return {
        entryId: entry.entryId,
        kind: entry.kind,
        displayName,
        images,
        ...(injection !== undefined && { injection }),
      };
    },
  };
}

/** The Ledger inventory entry when it records a Worldbook or Character entry, both installed in the managed Worldbook. */
export function ledgerWorldbookEntry<Entry extends Readonly<{ kind: TavernRuntimeKind }>>(
  entry: Entry | null | undefined,
): Extract<Entry, Readonly<{ kind: WorkshopEntityEntryKind }>> | null {
  return entry !== null && entry !== undefined && isWorkshopEntityEntryKind(entry.kind)
    ? entry as Extract<Entry, Readonly<{ kind: WorkshopEntityEntryKind }>>
    : null;
}
