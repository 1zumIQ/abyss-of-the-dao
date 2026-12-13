import type { Metadata } from 'next';
import { messages } from '@/app/composition/route-messages';
import { parseLocale, selectMessage, translate } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { getPublishedChangelog, projectChangelogNavigation } from '@/app/[locale]/(route-modal)/changelog/_lib/changelog-projection';
import { ChangelogTimeline } from '@/app/[locale]/(route-modal)/changelog/_components/ChangelogTimeline';
import { formatWikiTitle, localizedPageMetadata } from '@/platform/publishing/metadata';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale);
    if (!locale) return {};

    return {
      title: formatWikiTitle(translate(messages, locale, 'versionChangelog')),
      description: translate(messages, locale, 'versionChangelogDescription'),
      ...localizedPageMetadata('/changelog', locale),
    };
  }));
}

export const dynamic = 'force-static';
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const revalidate = 31_536_000;

// The changelog page owns its full shell (header, app-shell main, version
// sidebar) instead of delegating it to a segment layout: when a root-level
// `/modal/**` navigation preserves this page as the modal background, only the
// page leaf is guaranteed to survive — a segment layout above it can be
// dropped by the client router, stripping the shell from the background.
// `main` renders inside the header's route shell so it inherits the shell's
// desktop layout tokens (`--desktop-content-top`) like the other catalog pages.
export default function ChangelogPage() {
  return runPromise(Effect.gen(function* () {
    const changelog = yield* portStep(() => getPublishedChangelog());
    const changelogNavigationItems = projectChangelogNavigation(changelog);
    return (
      <WikiRouteHeader version={DEFAULT_VERSION_KEY} section="changelog">
        <main className="l-app-shell c-character-detail c-changelog-page" aria-labelledby="changelog-title">
          <div className="c-character-detail__stage">
            <div className="c-character-detail__reader-panel" style={{ minHeight: 'auto' }}>
              <div className="c-character-detail__hero">
                <div className="c-character-detail__title-stack">
                  <div className="c-character-detail__title-row">
                    <h1 id="changelog-title"><LocalizedMessage message={selectMessage(messages, 'versionChangelog')} /></h1>
                  </div>
                  <p>
                    <LocalizedMessage message={selectMessage(messages, 'characterChangeTracking')} /></p>
                </div>
                <div className="c-character-detail__meta-badges c-character-detail__hero-badges">
                  <Badge variant="secondary"><LocalizedMessage message={selectMessage(messages, 'wikiTool')} /></Badge>
                  <Badge variant="outline"><LocalizedMessage message={selectMessage(messages, 'changelog')} /></Badge>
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

              <div className="c-changelog__layout">
                <aside className="c-changelog__sidebar c-scroll-region">
                  <div className="c-changelog__sidebar-inner">
                    <span className="c-changelog__sidebar-title"><LocalizedMessage message={selectMessage(messages, 'versionDirectory')} /></span>
                    <nav className="c-changelog__nav-list">
                      {changelogNavigationItems.map((item) => (
                        <a
                          key={item.version}
                          href={`#version-${item.version}`}
                          className="c-changelog__nav-link"
                        >
                          <span className="c-changelog__nav-dot" />
                          <span className="c-changelog__nav-text">{item.label} <LocalizedMessage message={selectMessage(messages, 'version')} /></span>
                        </a>
                      ))}
                    </nav>
                  </div>
                </aside>

                <div className="c-changelog__content">
                  <ChangelogTimeline items={changelog} />
                </div>
              </div>
            </div>
          </div>
        </main>
      </WikiRouteHeader>
    );
  }));
}
