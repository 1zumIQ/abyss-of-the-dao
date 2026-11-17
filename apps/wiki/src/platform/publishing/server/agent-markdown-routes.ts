import 'server-only';

import { notFound, redirect } from 'next/navigation';
import { characterPath, isCanonicalRouteName } from '@daoyuan/content/character/routes';
import { isCanonicalLoreCategory, isCanonicalLoreEntrySlug, loreEntryPath } from '@daoyuan/content/lore/routes';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { workshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';
import {
  createMarkdownDetailResponse,
  renderCharacterMarkdown,
  renderLoreMarkdown,
  renderWorkshopEntryMarkdown,
} from '@daoyuan/publishing/markdown';
import { absoluteAgentUrl } from './agent-markdown-paths';
import { characterMarkdownPath, loreMarkdownPath } from '@daoyuan/publishing/paths';
import { resolveMetadataBaseUrl } from './site-url';
import { requirePublishedVersion, wikiCatalog, wikiWorkshopDatasets } from '@/platform/catalog';

export type CharacterMarkdownParams = {
  version: string;
  name: string;
};

export type LoreMarkdownParams = {
  version: string;
  category: string;
  entry: string;
};

export type WorkshopEntryMarkdownParams = {
  entryId: string;
};

type MarkdownAccessMode = 'direct' | 'negotiated';

export async function handleCharacterMarkdownRoute(
  paramsPromise: Promise<CharacterMarkdownParams>,
  mode: MarkdownAccessMode,
  enabled = true,
): Promise<Response> {
  if (!enabled) notFound();

  const { version: rawVersion, name: rawName } = await paramsPromise;
  // A thrown 404 is not stored for a route handler; unusable bytes fail it.
  const version = await requirePublishedVersion(rawVersion);

  const resolution = await wikiCatalog.resolveCharacterRouteName(version, rawName);
  if (!resolution) notFound();

  if (resolution.matchedBy === 'alias' || !isCanonicalRouteName(rawName, resolution.canonicalName)) {
    redirect(mode === 'direct'
      ? characterMarkdownPath(version, resolution.canonicalName)
      : characterPath(version, resolution.canonicalName));
  }

  const [charactersForNavigation, loreData] = await Promise.all([
    wikiCatalog.getCharacterNavigationEntries(version),
    wikiCatalog.getLoreIndexData(version),
  ]);
  const markdown = await renderCharacterMarkdown({
    ...resolution,
    siteUrl: resolveMetadataBaseUrl(),
    version,
    charactersForNavigation,
    loreEntriesForLinks: loreData.entries,
  });
  const canonicalUrl = absoluteAgentUrl(characterPath(version, resolution.canonicalName));

  return createMarkdownDetailResponse(markdown, canonicalUrl);
}

export async function handleLoreMarkdownRoute(
  paramsPromise: Promise<LoreMarkdownParams>,
  mode: MarkdownAccessMode,
  enabled = true,
): Promise<Response> {
  if (!enabled) notFound();

  const { version: rawVersion, category: rawCategory, entry: rawEntry } = await paramsPromise;
  // A thrown 404 is not stored for a route handler; unusable bytes fail it.
  const version = await requirePublishedVersion(rawVersion);

  const [loreData, characterNavigation] = await Promise.all([
    wikiCatalog.getLoreEntryData(version, rawCategory, rawEntry),
    wikiCatalog.getCharacterNavigationEntries(version),
  ]);
  if (!loreData) notFound();
  if (!isCanonicalLoreCategory(rawCategory, loreData.category) || !isCanonicalLoreEntrySlug(rawEntry, loreData.entry)) {
    redirect(mode === 'direct'
      ? loreMarkdownPath(version, loreData.entry)
      : loreEntryPath(version, loreData.entry));
  }

  const markdown = await renderLoreMarkdown({
    siteUrl: resolveMetadataBaseUrl(),
    version,
    entry: loreData.entry,
    characterLinks: characterNavigation.map(({ name, aliases }) => ({ name, aliases })),
    loreEntriesForLinks: loreData.entries,
  });
  const canonicalUrl = absoluteAgentUrl(loreEntryPath(version, loreData.entry));

  return createMarkdownDetailResponse(markdown, canonicalUrl);
}

/**
 * A Workshop entry's Markdown, direct or negotiated alike: its route has one
 * canonical form, so it never redirects. The entry read is the handler's gate:
 * unusable published bytes fail it, deployment assets and a segment that is
 * no entry UUID answer 404, as does an entry the catalog does not publish as
 * this kind. A route handler's thrown 404 is never stored.
 */
export async function handleWorkshopEntryMarkdownRoute(
  paramsPromise: Promise<WorkshopEntryMarkdownParams>,
  kind: WikiEntryKind,
  enabled = true,
): Promise<Response> {
  if (!enabled) notFound();

  const { entryId } = await paramsPromise;
  const { workshopPackage, document } = await wikiWorkshopDatasets.requireEntry(entryId, kind);
  const markdown = renderWorkshopEntryMarkdown({
    siteUrl: resolveMetadataBaseUrl(),
    packageId: workshopPackage.packageId,
    packageTitle: workshopPackage.title,
    document,
  });
  return createMarkdownDetailResponse(markdown, absoluteAgentUrl(workshopEntryPath(kind, document.id)));
}
