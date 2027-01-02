import { assessDirectoryInjection } from '@daoyuan/card-data/directory-injection';
import type { DirectoryInjectionStatus } from '@daoyuan/card-data/directory-injection/contract';
import { directoryUids } from '@daoyuan/card-data/bundles';
import { hasFullBuiltinDlcs } from '@daoyuan/content/workshop-identity';
import type { CardManifestData } from '@daoyuan/domain/card-manifest';
import type { LocalCardManifestBindingV1 } from './card-manifest-binding';
import type { LocalSnapshotV1 } from './local-snapshot';

const byUid = new Map<number, keyof typeof directoryUids>();
for (const kind of Object.keys(directoryUids) as (keyof typeof directoryUids)[]) byUid.set(directoryUids[kind], kind);

export function staticDirectoryKind(uid: number) {
  return byUid.get(uid);
}

/** Resolve controller-managed directories once per card source by physical UID. */
export function staticDirectoryEntries({ coreVersion, entries }: CardManifestData) {
  if (!hasFullBuiltinDlcs(coreVersion)) return [];
  const directories = [];
  for (const { entryId, sourceBinding } of entries) {
    if (sourceBinding.sourceType === 'worldbook' && staticDirectoryKind(sourceBinding.sourceId)) {
      directories.push({ entryId, uid: sourceBinding.sourceId, title: sourceBinding.sourceName });
    }
  }
  return directories;
}

// Switch edits and Undo keep the same immutable capture. Retain only its
// status, never the compiled filters or the worldbook text they close over.
const statuses = new WeakMap<LocalSnapshotV1, Readonly<{
  coreVersion: string | undefined;
  status: DirectoryInjectionStatus | null;
}>>();

/**
 * The assessment chat uses, on the same captured books: what works now,
 * before any planned change. Null for a card file, which no chat reads.
 */
export function capturedDirectoryInjection(
  binding: LocalCardManifestBindingV1 | null,
  snapshot: LocalSnapshotV1 | null,
): DirectoryInjectionStatus | null {
  if (!binding || !snapshot?.tavern) return null;
  const coreVersion = binding.status === 'exact' ? binding.coreVersion : undefined;
  const cached = statuses.get(snapshot);
  if (cached && cached.coreVersion === coreVersion) return cached.status;
  const { installation, diagnostics, worldbookSources, unusableItems } = snapshot.tavern;
  const noticed = (code: string) => diagnostics.some(notice => notice.code === code);
  const assessment = assessDirectoryInjection({
    coreVersion,
    workshopBook: noticed('ownership-ambiguous') ? 'ambiguous'
      : installation === null ? 'missing'
        : noticed('orphan-binding-marker') ? 'unlinked' : 'linked',
    replacements: installation?.replacements ?? [],
    primary: {
      entries: snapshot.projection.worldbooks.flatMap(({ locator, contentIdentity }, index) => (
        worldbookSources[index]?.source === 'primary' && locator && contentIdentity.kind === 'tavern-observable'
          && contentIdentity.value.kind === 'worldbook'
          ? [{ uid: locator.sourceId, name: locator.sourceName, content: contentIdentity.value.content.content }] : [])),
      unusableItems: unusableItems.filter(({ scope }) => scope === 'primaryWorldbook'),
    },
  });
  const status = assessment && Object.freeze({
    reason: assessment.reason, affected: assessment.affected, recovery: assessment.recovery,
  });
  statuses.set(snapshot, { coreVersion, status });
  return status;
}
