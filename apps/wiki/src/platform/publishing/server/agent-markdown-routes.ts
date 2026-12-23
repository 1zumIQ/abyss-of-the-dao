import 'server-only';

import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { notFound, redirect } from 'next/navigation';
import { characterPath, isCanonicalRouteName } from '@daoyuan/content/character/routes';
import { isCanonicalLoreCategory, isCanonicalLoreEntrySlug, loreEntryPath } from '@daoyuan/content/lore/routes';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import {
  createMarkdownDetailResponse,
  renderCharacterMarkdown,
  renderLoreMarkdown,
  renderWorkshopEntryMarkdown,
} from '@daoyuan/publishing/markdown';
import { characterMarkdownPath, loreMarkdownPath } from '@daoyuan/publishing/paths';
import { resolveMetadataBaseUrl } from './site-url';
import { requirePublishedVersion, wikiCatalog, wikiWorkshopDatasets } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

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

/** Whether a request names the `/md` address or negotiates Markdown at the page's own. */
type MarkdownAccessMode = 'direct' | 'negotiated';

export function handleCharacterMarkdownRoute(
  paramsPromise: Promise<CharacterMarkdownParams>,
  mode: MarkdownAccessMode,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    if (!isAgentFriendlyEnabled(process.env)) notFound();

    const { version: rawVersion, name: rawName } = yield* portStep(() => paramsPromise);
    // A thrown 404 is not stored for a route handler; unusable bytes fail it.
    const version = yield* portStep(() => requirePublishedVersion(rawVersion));

    const character = yield* portStep(() => wikiCatalog.findDatasetCharacterByName(version, rawName));
    if (!character) notFound();

    if (!isCanonicalRouteName(rawName, character.name)) {
      redirect(mode === 'direct'
        ? characterMarkdownPath(version, character.name)
        : characterPath(version, character.name));
    }

    const [charactersForNavigation, loreData] = yield* Effect.all([
      portStep(() => wikiCatalog.getCharacterNavigationEntries(version)),
      portStep(() => wikiCatalog.getLoreIndexData(version)),
    ], { concurrency: 'unbounded' });
    const detail = yield* portStep(() => renderCharacterMarkdown({
      character,
      canonicalName: character.name,
      siteUrl: resolveMetadataBaseUrl(),
      version,
      charactersForNavigation,
      loreEntriesForLinks: loreData.entries,
    }));

    return createMarkdownDetailResponse(detail);
  }));
}

export function handleLoreMarkdownRoute(
  paramsPromise: Promise<LoreMarkdownParams>,
  mode: MarkdownAccessMode,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    if (!isAgentFriendlyEnabled(process.env)) notFound();

    const { version: rawVersion, category: rawCategory, entry: rawEntry } = yield* portStep(() => paramsPromise);
    // A thrown 404 is not stored for a route handler; unusable bytes fail it.
    const version = yield* portStep(() => requirePublishedVersion(rawVersion));

    const [loreData, characterNavigation] = yield* Effect.all([
      portStep(() => wikiCatalog.getLoreEntryData(version, rawCategory, rawEntry)),
      portStep(() => wikiCatalog.getCharacterNavigationEntries(version)),
    ], { concurrency: 'unbounded' });
    if (!loreData) notFound();
    if (!isCanonicalLoreCategory(rawCategory, loreData.category) || !isCanonicalLoreEntrySlug(rawEntry, loreData.entry)) {
      redirect(mode === 'direct'
        ? loreMarkdownPath(version, loreData.entry)
        : loreEntryPath(version, loreData.entry));
    }

    const detail = yield* portStep(() => renderLoreMarkdown({
      siteUrl: resolveMetadataBaseUrl(),
      version,
      entry: loreData.entry,
      characterLinks: characterNavigation,
      loreEntriesForLinks: loreData.entries,
    }));

    return createMarkdownDetailResponse(detail);
  }));
}

/**
 * A Workshop entry's Markdown, direct or negotiated alike: its route has one
 * canonical form, so it never redirects. The entry read is the handler's gate:
 * unusable published bytes fail it, a segment that is no entry UUID answers
 * 404, as does an entry the catalog does not publish as this kind. A route
 * handler's thrown 404 is never stored.
 */
export function handleWorkshopEntryMarkdownRoute(
  paramsPromise: Promise<WorkshopEntryMarkdownParams>,
  kind: WikiEntryKind,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    if (!isAgentFriendlyEnabled(process.env)) notFound();

    const { entryId } = yield* portStep(() => paramsPromise);
    const { workshopPackage, document } = yield* portStep(() => wikiWorkshopDatasets.requireEntry(entryId, kind));
    return createMarkdownDetailResponse(renderWorkshopEntryMarkdown({
      siteUrl: resolveMetadataBaseUrl(),
      packageId: workshopPackage.packageId,
      packageTitle: workshopPackage.title,
      document,
    }));
  }));
}
