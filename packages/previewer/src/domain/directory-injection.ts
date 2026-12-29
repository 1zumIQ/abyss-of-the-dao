import { assessDirectoryInjection, type DirectoryInjection } from '@daoyuan/card-data/directory-injection';

import type { LocalCardManifestBindingV1 } from './card-manifest-binding';
import type { LocalSnapshotV1 } from './local-snapshot';

/**
 * The assessment chat uses, on the same captured books: what works now,
 * before any planned change. Null for a card file, which no chat reads.
 */
export function capturedDirectoryInjection(
  binding: LocalCardManifestBindingV1 | null,
  snapshot: LocalSnapshotV1 | null,
): DirectoryInjection | null {
  if (!binding || !snapshot?.tavern) return null;
  const { installation, diagnostics, worldbookSources, unusableItems } = snapshot.tavern;
  const noticed = (code: string) => diagnostics.some(notice => notice.code === code);
  return assessDirectoryInjection({
    coreVersion: binding.status === 'exact' ? binding.coreVersion : undefined,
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
}
