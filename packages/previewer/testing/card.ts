import type { CardManifestDataV1 } from '@daoyuan/domain/card-manifest';
import { decodeLocalSnapshotBytes } from '@daoyuan/previewer/domain/local-snapshot';

export function localCardSnapshot(name: string, worldbooks: readonly unknown[], regexes: readonly unknown[] = []) {
  const card = { data: { name, character_book: { entries: worldbooks }, extensions: { regex_scripts: regexes } } };
  return decodeLocalSnapshotBytes(new TextEncoder().encode(JSON.stringify(card)));
}

type ManifestComponent = CardManifestDataV1['components'][number];

export function manifestComponent(
  fields: Pick<ManifestComponent, 'id' | 'displayName'> & Partial<ManifestComponent>,
): ManifestComponent {
  return { description: '', required: false, memberEntryIds: [], dependencies: {}, conflicts: {}, ...fields };
}
