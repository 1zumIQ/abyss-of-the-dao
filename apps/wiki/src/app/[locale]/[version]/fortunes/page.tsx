import { messages } from '@/app/composition/route-messages';
import { parseLocale, selectMessage, translate } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Badge } from '@daoyuan/ui/badge';
import { FortuneCountBadge } from '@/app/[locale]/[version]/fortunes/_components/FortuneCountBadge';
import { FortuneDirectory } from '@/app/[locale]/[version]/fortunes/_components/FortuneDirectory';
import { FortuneGallery } from '@/app/[locale]/[version]/fortunes/_components/FortuneGallery';
import { FortunePageProvider } from '@/app/[locale]/[version]/fortunes/_components/FortunePageProvider';
import { getFortuneSummaryData } from '@/features/fortune/data';
import { PUBLISHED_VERSION_KEYS, normalizeVersionKey, VERSION_LABELS } from '@daoyuan/content/versioning';
import { fortuneIndexPath } from '@/features/fortune/routes';
import { formatWikiTitle, localizedPageMetadata } from '@/platform/publishing/metadata';
import { loadCatalogSearchSession } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type FortunePageParams = {
  version: string;
};

// Versions are a compiled domain: other values are rejected without being stored.
export const dynamicParams = false;
export const dynamic = 'force-static';
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const revalidate = 31_536_000;

export function generateStaticParams() {
  return PUBLISHED_VERSION_KEYS.map((version) => ({ version }));
}

export function generateMetadata({ params }: { params: Promise<FortunePageParams & { locale: string }> }): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const { locale: rawLocale, version: rawVersion } = yield* portStep(() => params);
    const locale = parseLocale(rawLocale);
    const version = normalizeVersionKey(rawVersion);
    if (!locale || !version) return {};

    const page = localizedPageMetadata(fortuneIndexPath(version), locale);
    return {
      title: formatWikiTitle(translate(messages, locale, 'fortuneLibrary'), VERSION_LABELS[version]),
      description: translate(messages, locale, 'fortuneLibraryDescription', { p0: VERSION_LABELS[version] }),
      alternates: page.alternates,
      openGraph: {
        ...page.openGraph,
        title: formatWikiTitle(translate(messages, locale, 'fortuneLibrary')),
        description: translate(messages, locale, 'browseFortuneLibrary', { p0: VERSION_LABELS[version] }),
      },
    };
  }));
}

export default function FortunePage({ params }: { params: Promise<FortunePageParams> }) {
  return runPromise(Effect.gen(function* () {
    const { version: rawVersion } = yield* portStep(() => params);
    const version = normalizeVersionKey(rawVersion);
    if (!version) notFound();
    const [initialData, searchSession] = yield* Effect.all([
      portStep(() => getFortuneSummaryData(version)),
      portStep(() => loadCatalogSearchSession(version)),
    ], { concurrency: 'unbounded' });

    return (
      <main className="l-app-shell c-character-detail c-fortune-page" aria-labelledby="fortune-title">
        <div className="c-character-detail__stage">
          <article className="c-character-detail__shell c-fortune-page__shell">
            <CatalogSearchSessionProvider session={searchSession}>
              <FortunePageProvider key={version} version={version} initialData={initialData}>
                <FortuneDirectory />
                <section className="c-character-detail__reader-panel c-fortune-page__reader" aria-labelledby="fortune-title">
                  <div className="c-character-detail__hero">
                    <div className="c-character-detail__title-stack">
                      <div className="c-character-detail__title-row">
                        <h1 id="fortune-title"><LocalizedMessage message={selectMessage(messages, 'fortuneLibrary')} /></h1>
                      </div>
                      <p className="c-fortune-page__intro"><LocalizedMessage message={selectMessage(messages, 'fortuneLibraryIntroduction')} /></p>
                    </div>
                    <div className="c-character-detail__meta-badges c-character-detail__hero-badges">
                      <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
                      <FortuneCountBadge />
                    </div>
                  </div>

                  <div
                    className="c-character-detail__separator"
                    role="separator"
                    aria-orientation="horizontal"
                  >
                    <div className="c-character-detail__separator-line" />
                    <span className="c-character-detail__separator-icon">✦</span>
                    <div className="c-character-detail__separator-line" />
                  </div>

                  <FortuneGallery />
                </section>
              </FortunePageProvider>
            </CatalogSearchSessionProvider>
          </article>
        </div>
      </main>
    );
  }));
}
