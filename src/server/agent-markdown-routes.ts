import 'server-only';

import { notFound, redirect } from 'next/navigation';
import { normalizeVersionKey } from '../config/versions';
import { characterPath, isCanonicalRouteName } from '../domain/characterRoute';
import { isCanonicalLoreCategory, isCanonicalLoreEntrySlug, loreEntryPath } from '../domain/loreRoute';
import {
  absoluteAgentUrl,
  characterMarkdownPath,
  createMarkdownDetailResponse,
  loreMarkdownPath,
  renderCharacterMarkdown,
  renderLoreMarkdown,
} from './agent-markdown';
import {
  getAllCharacterRouteParams,
  getCharacterDetailRouteData,
  getCharacterLoreLinkEntries,
} from './character-data';
import { getAllLoreEntryRouteParams, getLoreEntryRouteData } from './lore-data';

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

export async function generateCharacterMarkdownStaticParams() {
  return getAllCharacterRouteParams();
}

export async function generateLoreMarkdownStaticParams() {
  return getAllLoreEntryRouteParams();
}

export async function handleCharacterMarkdownRoute(
  paramsPromise: Promise<CharacterMarkdownParams>,
  mode: MarkdownAccessMode,
): Promise<Response> {
  const { version: rawVersion, name: rawName } = await paramsPromise;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const routeData = await getCharacterDetailRouteData(version, rawName);
  if (!routeData) notFound();

  if (routeData.matchedBy === 'alias' || !isCanonicalRouteName(rawName, routeData.canonicalName)) {
    redirect(mode === 'direct'
      ? characterMarkdownPath(version, routeData.canonicalName)
      : characterPath(version, routeData.canonicalName));
  }

  const markdown = await renderCharacterMarkdown({
    ...routeData,
    loreEntriesForLinks: await getCharacterLoreLinkEntries(version),
  });
  const canonicalUrl = absoluteAgentUrl(characterPath(version, routeData.canonicalName));

  return createMarkdownDetailResponse(markdown, canonicalUrl, {
    varyAccept: mode === 'negotiated',
  });
}

export async function handleLoreMarkdownRoute(
  paramsPromise: Promise<LoreMarkdownParams>,
  mode: MarkdownAccessMode,
): Promise<Response> {
  const { version: rawVersion, category: rawCategory, entry: rawEntry } = await paramsPromise;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const routeData = await getLoreEntryRouteData(version, rawCategory, rawEntry);
  if (!routeData) notFound();
  if (!isCanonicalLoreCategory(rawCategory, routeData.category) || !isCanonicalLoreEntrySlug(rawEntry, routeData.entry)) {
    redirect(mode === 'direct'
      ? loreMarkdownPath(version, routeData.entry)
      : loreEntryPath(version, routeData.entry));
  }

  const markdown = await renderLoreMarkdown({
    version,
    entry: routeData.entry,
    characterLinks: routeData.characterLinks,
    loreEntriesForLinks: routeData.entries,
  });
  const canonicalUrl = absoluteAgentUrl(loreEntryPath(version, routeData.entry));

  return createMarkdownDetailResponse(markdown, canonicalUrl, {
    varyAccept: mode === 'negotiated',
  });
}
