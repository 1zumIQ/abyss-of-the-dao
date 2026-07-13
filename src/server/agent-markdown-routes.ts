import 'server-only';

import { notFound, redirect } from 'next/navigation';
import { isAgentFriendlyEnabled } from '../config/agent-friendly.cjs';
import { normalizeVersionKey } from '../config/versions';
import { characterPath, isCanonicalRouteName } from '../domain/characterRoute';
import { isCanonicalLoreCategory, isCanonicalLoreEntrySlug, loreEntryPath } from '../domain/loreRoute';
import {
  createMarkdownDetailResponse,
  renderCharacterMarkdown,
  renderLoreMarkdown,
} from './agent-markdown';
import { absoluteAgentUrl, characterMarkdownPath, loreMarkdownPath } from './agent-markdown-paths';
import {
  getAllCharacterRouteParams,
  getCharacterDetailRouteData,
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
  if (!isAgentFriendlyEnabled()) return [];
  return getAllCharacterRouteParams();
}

export async function generateLoreMarkdownStaticParams() {
  if (!isAgentFriendlyEnabled()) return [];
  return getAllLoreEntryRouteParams();
}

export async function handleCharacterMarkdownRoute(
  paramsPromise: Promise<CharacterMarkdownParams>,
  mode: MarkdownAccessMode,
): Promise<Response> {
  requireAgentFriendlyEnabled();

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
  requireAgentFriendlyEnabled();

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

function requireAgentFriendlyEnabled(): void {
  if (!isAgentFriendlyEnabled()) notFound();
}
