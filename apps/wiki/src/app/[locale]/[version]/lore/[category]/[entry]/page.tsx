import { messages } from '@/app/composition/route-messages';
import { parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { PageSources } from '@/app/composition/PageSources';
import { normalizeVersionKey, VERSION_LABELS } from '@daoyuan/content/versioning';
import { LoreEntryPage } from '@/features/lore/LoreEntryPage';
import { isCanonicalLoreCategory, isCanonicalLoreEntrySlug, loreEntryPath } from '@daoyuan/content/lore/routes';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { localizedPageMetadata } from '@/platform/publishing/server/page-metadata';
import { wikiCatalog } from '@/platform/catalog';
import { versionTermLinkSourcesInBody } from '@daoyuan/content/terms/markdown-text';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type LoreEntryPageParams = {
  version: string;
  category: string;
  entry: string;
};

// The page renders inside the category layout's Suspense boundary, where its
// own notFound() would stream a 200. vinext evaluates these static params per
// uncached request against the request's catalog instead: a new entry renders
// on demand, and an unknown one is a 404 that is never stored.
export const dynamicParams = false;
export const dynamic = 'force-static';
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const revalidate = 31_536_000;

export function generateStaticParams() {
  return runPromise(portStep(() => wikiCatalog.getAllLoreEntryRouteParams()));
}

export function generateMetadata({ params }: { params: Promise<LoreEntryPageParams & { locale: string }> }): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const { locale: rawLocale, version: rawVersion, category: rawCategory, entry: rawEntry } = yield* portStep(() => params);
    const locale = parseLocale(rawLocale);
    const version = normalizeVersionKey(rawVersion);
    if (!locale || !version) return {};

    const data = yield* portStep(() => wikiCatalog.getLoreEntryData(version, rawCategory, rawEntry));
    if (!data) return {};

    const page = localizedPageMetadata(loreEntryPath(version, data.entry), locale);
    const description = (yield* portStep(() => wikiCatalog.findLoreSummary(version, data.entry)))
      ?? translate(messages, locale, 'loreEntryDescription', { p0: VERSION_LABELS[version], p1: data.entry.title, p2: data.entry.category });

    return {
      title: formatWikiTitle(data.entry.title, data.entry.category, VERSION_LABELS[version]),
      description,
      alternates: page.alternates,
      openGraph: {
        ...page.openGraph,
        title: formatWikiTitle(data.entry.title),
        description,
      },
    };
  }));
}

export default function LoreEntryRoutePage({ params }: { params: Promise<LoreEntryPageParams & { locale: string }> }) {
  return runPromise(Effect.gen(function* () {
    const { locale, version: rawVersion, category: rawCategory, entry: rawEntry } = yield* portStep(() => params);
    const version = normalizeVersionKey(rawVersion);
    if (!version) notFound();

    const [data, characterLinks] = yield* Effect.all([
      portStep(() => wikiCatalog.getLoreEntryData(version, rawCategory, rawEntry)),
      portStep(() => wikiCatalog.getCharacterNavigationEntries(version)),
    ], { concurrency: 'unbounded' });
    if (!data) notFound();
    if (!isCanonicalLoreCategory(rawCategory, data.category) || !isCanonicalLoreEntrySlug(rawEntry, data.entry)) {
      redirect(loreEntryPath(version, data.entry));
    }

    // Of the version's entries and characters, only those the body can link.
    const linkable = versionTermLinkSourcesInBody(version, data.entry.rawText, {
      characters: characterLinks,
      lore: data.entries,
    });

    return (
      <>
        <LoreEntryPage
          source={{ kind: 'builtin', version, entry: data.entry }}
          entries={linkable.lore}
          characterLinks={linkable.characters.map(({ name, aliases }) => ({ name, aliases }))}
          previousEntry={data.previousEntry}
          nextEntry={data.nextEntry}
        />
        <PageSources locale={locale} page={loreEntryPath(version, data.entry)} section="lore" version={version} />
      </>
    );
  }));
}
