import { readFile } from 'node:fs/promises';
import * as z from 'zod';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { deriveRegisteredCardSourceOriginals } from '@daoyuan/card-data/source-originals';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import { cardEntryReplacementVariants } from '@daoyuan/domain/card-manifest';
import { generateWorkshopEntryPatch, type WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';

type RegexContent = Readonly<Record<string, WorkshopEntryPatchJson>>;

export async function creatorReplacements(versions: readonly string[]) {
  const cores = await Promise.all(versions.map(loadPublishedCardCoreSnapshot));
  const cards = cores.map(core => core.card);
  const ids = new Set(cards.map(card => z.tuple([z.string()]).parse(
    card.entryGroups.find(group => group.id === 'daoyuan.character_creator')?.memberEntryIds,
  )[0]));
  const [entryId] = z.tuple([z.string()]).parse([...ids]);
  return cardEntryReplacementVariants(cards, entryId);
}

export async function creatorOriginal(version: string, entryId: string) {
  const core = await loadPublishedCardCoreSnapshot(version);
  const source: unknown = JSON.parse(await readFile(catalogDataCardSourcePath(version), 'utf8'));
  const original = deriveRegisteredCardSourceOriginals(core, source).original(entryId);
  if (original?.status !== 'available' || original.kind !== 'regex') throw new Error(`Creator original unavailable on ${version}`);
  return original.content as RegexContent;
}

export function creatorPatch(regex: RegexContent, original: RegexContent) {
  return generateWorkshopEntryPatch(original, { ...regex, id: original.id!, scriptName: original.scriptName! });
}
