import {
  observableWorkshopTavernWorldbookSecondaryKeys,
  projectWorkshopTavernWorldbookObservableV2,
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
} from '../../domain';
import {
  entryKey,
  nextFreeUid,
  replacementWrites,
  targetMaterializationFailure,
} from '../support';
import type { LedgerInventoryEntry, TavernRuntimeEntryKind, TavernRuntimeKind } from './behavior';
import type { VerifiedAddedEntry } from './verified-release';

type EntityContent = Extract<VerifiedAddedEntry, Readonly<{ kind: WorkshopEntityEntryKind }>>['content'];

/** The behavior an entry's Worldbook record has, apart from its identity, switch and host metadata. */
function controlledEntityEntry(entry: Parameters<typeof projectWorkshopTavernWorldbookObservableV2>[0]
  & Readonly<{ extra?: unknown }>): unknown {
  const { extra: _extra, ...observed } = entry;
  return projectWorkshopTavernWorldbookObservableV2(observed);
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
      const replacement = context.replacements.get(sourceKey);
      const replaced = replacement?.content as EntityContent | undefined;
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
      // Patched images belong to the installed entry, whether or not its body is written.
      const images = (replaced !== undefined
        ? replaced.images
        : signed !== undefined
          ? signed.content.images
          : reusableMetadata!.images).map((image) => ({
          ...image,
          tags: [...image.tags],
        }));
      const injection = replaced !== undefined && entry.kind === 'character'
        ? (replaced as Extract<VerifiedAddedEntry, Readonly<{ kind: 'character' }>>['content']).injection
        : signed === undefined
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
      // The expected content of a replaced entry, in place: its UID, name and
      // planned switch; the host metadata of the entry it rewrites stays.
      const replacedRecord = (content: EntityContent) => ({
        ...projectWorkshopDymodWorldbookToTavernV2(content.worldbook, name, entry.enabled),
        uid,
        extra: current?.extra ?? {},
      });
      const expectedTarget = replaced === undefined ? undefined : replacedRecord(replaced);
      const writeReplacement = expectedTarget !== undefined && replacementWrites({
        restoresSigned: entry.body.mode === 'restore-signed',
        write: replacement!.write,
        expected: controlledEntityEntry(expectedTarget),
        source: replacement!.sourceContent === undefined
          ? undefined
          : controlledEntityEntry(replacedRecord(replacement!.sourceContent as EntityContent)),
        current: current === null ? null : controlledEntityEntry(current),
      });
      const target = writeReplacement
        ? expectedTarget!
        : entry.body.mode === 'preserve-current'
        ? {
            ...current!,
            // Preserve the secondary keys the native Worldbook strategy evaluates.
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
