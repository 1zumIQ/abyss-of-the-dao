import { loadVerifiedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { buildRegisteredCardOriginalsDocument } from '@daoyuan/card-data/source-originals';
import { readRegisteredCardSourceFile } from '@daoyuan/card-data/source-originals/files';
import { getCardManifestRegistration } from '@daoyuan/content/versioning/cards';
import { decodeCardOriginalsDocument } from '@daoyuan/domain/card-manifest/originals';
import { workshopPatchedEntryContentSchema } from '@daoyuan/domain/entry-content';
import { projectWorkshopDymodRegexToTavernV2, projectWorkshopDymodWorldbookToTavernV2 } from '@daoyuan/rules/tavern-projection';

import type { WorkshopTavernPinnedCard } from '../bundle-bindings';

/** A registered card as its source ships it: the pinned card and the book and Regex the host shows. */
async function loadCard(version: string) {
  const name = getCardManifestRegistration(version)!.formalName;
  const core = await loadVerifiedCardCoreSnapshot(version);
  const published = await buildRegisteredCardOriginalsDocument(version, await readRegisteredCardSourceFile(version));
  const originals = new Map(Object.entries(decodeCardOriginalsDocument(published.json).originals).flatMap(([id, entry]) =>
    entry.status === 'available' ? [[id, entry.content] as const] : []));
  const card = { ...core.card, originals: { status: 'loaded', originals } } satisfies WorkshopTavernPinnedCard;
  const entries = core.card.entries.flatMap(({ entryId, kind, sourceBinding, defaultEnabled }) => {
    if (sourceBinding.sourceType !== 'worldbook' || (kind !== 'worldbook' && kind !== 'character') || !originals.has(entryId)) return [];
    const { worldbook } = workshopPatchedEntryContentSchema(kind, 'published').parse(originals.get(entryId));
    return [{ ...projectWorkshopDymodWorldbookToTavernV2(worldbook, sourceBinding.sourceName, defaultEnabled), uid: sourceBinding.sourceId }];
  });
  const regexes = core.card.entries.flatMap(({ entryId, sourceBinding }) => {
    if (sourceBinding.sourceType !== 'regex' || !originals.has(entryId)) return [];
    const original = workshopPatchedEntryContentSchema('regex', 'published').parse(originals.get(entryId));
    return [projectWorkshopDymodRegexToTavernV2(original, original.scriptName, original.id, !original.disabled)];
  });
  return { version, name, card, originals, entries, regexes };
}

export type Card = Awaited<ReturnType<typeof loadCard>>;

const loadedCards = new Map<string, Promise<Card>>();
export function registeredCard(version: string): Promise<Card> {
  const loaded = loadedCards.get(version) ?? loadCard(version);
  loadedCards.set(version, loaded);
  return loaded;
}
