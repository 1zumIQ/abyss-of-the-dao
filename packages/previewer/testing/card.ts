import { readRegisteredCardSourceFile } from '@daoyuan/card-data/source-originals/files';
import type { CardCoreVersion, CardManifestDataV1 } from '@daoyuan/domain/card-manifest';
import { decodeLocalSnapshotBytes } from '@daoyuan/previewer/domain/local-snapshot';

export function localCardSnapshot(name: string, worldbooks: readonly unknown[], regexes: readonly unknown[] = []) {
  const card = { data: { name, character_book: { entries: worldbooks }, extensions: { regex_scripts: regexes } } };
  return decodeLocalSnapshotBytes(new TextEncoder().encode(JSON.stringify(card)));
}

/** One built-in script of a registered card, as Preview reads it from the card file. */
export async function registeredCardScript(coreVersion: CardCoreVersion, sourceId: string) {
  const bytes = new TextEncoder().encode(JSON.stringify(await readRegisteredCardSourceFile(coreVersion)));
  const script = decodeLocalSnapshotBytes(bytes).projection.scripts.find(({ locator }) => locator.sourceId === sourceId);
  if (!script) throw new Error(`Card ${coreVersion} has no script ${sourceId}`);
  return script.contentIdentity.value;
}

type ManifestComponent = CardManifestDataV1['components'][number];

export function manifestComponent(
  fields: Pick<ManifestComponent, 'id' | 'displayName'> & Partial<ManifestComponent>,
): ManifestComponent {
  return { description: '', required: false, memberEntryIds: [], dependencies: {}, conflicts: {}, ...fields };
}
