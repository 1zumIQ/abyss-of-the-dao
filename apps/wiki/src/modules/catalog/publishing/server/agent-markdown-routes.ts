import 'server-only';

import { notFound, redirect } from 'next/navigation';
import { normalizeVersionKey } from '@daoyuan/content/versioning';
import {
  getAllCharacterRouteParams,
  getCharacterNavigationEntries,
  resolveCharacterRouteName,
} from '@/modules/catalog/character/query';
import { characterPath, isCanonicalRouteName } from '@daoyuan/content/character/routes';
import {
  getAllLoreEntryRouteParams,
  getLoreEntryData,
  getLoreIndexData,
} from '@/modules/catalog/lore/query';
import { isCanonicalLoreCategory, isCanonicalLoreEntrySlug, loreEntryPath } from '@daoyuan/content/lore/routes';
import {
  createMarkdownDetailResponse,
  renderCharacterMarkdown,
  renderLoreMarkdown,
} from '@daoyuan/publishing/markdown';
import { absoluteAgentUrl } from './agent-markdown-paths';
import { characterMarkdownPath, loreMarkdownPath } from '@daoyuan/publishing/paths';
import { resolveMetadataBaseUrl } from './site-url';

export type CharacterMarkdownParams = {
  version: string;
  name: string;
};

export type LoreMarkdownParams = {
  version: string;
  category: string;
  entry: string;
};

type MarkdownAccessMode = 'direct' | 'negotiated';

export async function generateCharacterMarkdownStaticParams(enabled = true) {
  if (!enabled) return [];
  return getAllCharacterRouteParams();
}

export async function generateLoreMarkdownStaticParams(enabled = true) {
  if (!enabled) return [];
  return getAllLoreEntryRouteParams();
}

export async function handleCharacterMarkdownRoute(
  paramsPromise: Promise<CharacterMarkdownParams>,
  mode: MarkdownAccessMode,
  enabled = true,
): Promise<Response> {
  if (!enabled) notFound();

  const { version: rawVersion, name: rawName } = await paramsPromise;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const resolution = await resolveCharacterRouteName(version, rawName);
  if (!resolution) notFound();

  if (resolution.matchedBy === 'alias' || !isCanonicalRouteName(rawName, resolution.canonicalName)) {
    redirect(mode === 'direct'
      ? characterMarkdownPath(version, resolution.canonicalName)
      : characterPath(version, resolution.canonicalName));
  }

  const [charactersForNavigation, loreData] = await Promise.all([
    getCharacterNavigationEntries(version),
    getLoreIndexData(version),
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
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const [loreData, characterNavigation] = await Promise.all([
    getLoreEntryData(version, rawCategory, rawEntry),
    getCharacterNavigationEntries(version),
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
