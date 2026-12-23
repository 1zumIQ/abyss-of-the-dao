import 'server-only';

import type { Route } from 'next';
import { fortuneIndexPath } from '@daoyuan/content/fortune/routes';
import { VERSION_LABELS, versionPath, type VersionKey } from '@daoyuan/content/versioning';
import { WORKSHOP_WIKI_PATH } from '@daoyuan/content/wiki-dataset/routes';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { DEFAULT_LOCALE, defineMessages, parseLocale, translate } from '@daoyuan/i18n/core';
import { localizedPathname } from '@daoyuan/i18n/routing';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import * as Effect from 'effect/Effect';

import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { loadPublishedVersionKeys } from '@/platform/catalog';
import { workshopListTitle } from '@/features/workshop-dataset/breadcrumbs';
import { messages as workshopMessages } from '@/features/workshop-dataset/messages';
import { markdownPathOfPage } from '@/platform/publishing/markdown-pages';
import { catalogListPath } from '@/shared/routing/catalog-list-path';

import { WorkshopBrowsingGate } from './WorkshopBrowsingGate';

const messages = defineMessages({
  en: {
    label: 'Sources and formats',
    viewMarkdown: 'View Markdown', browseSource: 'Browse this source in Markdown',
    versions: 'Game versions', community: 'Community',
  },
  zh: {
    label: '来源与格式',
    viewMarkdown: '查看 Markdown', browseSource: '以 Markdown 浏览此来源',
    versions: '游戏版本', community: '社区',
  },
});

/** The catalog a page belongs to, which a change of source keeps where the other source has it. */
type PageSourceSection = 'home' | 'character' | 'lore' | 'fortune';

function sectionPath(section: PageSourceSection, version: VersionKey | null): string {
  if (section === 'character' || section === 'lore') return catalogListPath(section, version);
  if (version === null) return WORKSHOP_WIKI_PATH;
  return section === 'home' ? versionPath(version) : fortuneIndexPath(version);
}

/**
 * The foot of a content page: its Markdown document, the directory of its
 * source, and the same section in every other source. A page renders it with
 * its own canonical path once it has found its content, so no missing page
 * offers a document. The links are ordinary server-rendered anchors in the
 * page's language.
 */
export function PageSources({ locale: rawLocale, page, section, version }: Readonly<{
  locale: string;
  /** The page's canonical path without a locale. */
  page: string;
  section: PageSourceSection;
  /** The page's game version; null for the Workshop. */
  version: VersionKey | null;
}>) {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale(rawLocale) ?? DEFAULT_LOCALE;
    const versions = [...(yield* portStep(() => loadPublishedVersionKeys()))].reverse();
    const sourceHome = version === null ? WORKSHOP_WIKI_PATH : versionPath(version);
    const documents = isAgentFriendlyEnabled(process.env)
      ? [
        { path: markdownPathOfPage(page), label: translate(messages, locale, 'viewMarkdown') },
        ...(page === sourceHome ? [] : [{ path: markdownPathOfPage(sourceHome), label: translate(messages, locale, 'browseSource') }]),
      ]
      : [];
    const source = (path: string, label: string, isCurrent: boolean) => (
      <IntentPrefetchLink
        key={path}
        href={localizedPathname(path, locale) as Route}
        prefetchMode="full"
        aria-current={isCurrent ? 'true' : undefined}
      >
        {label}
      </IntentPrefetchLink>
    );
    const community = (
      <section>
        <h2>{translate(messages, locale, 'community')}</h2>
        {section === 'character' || section === 'lore'
          ? source(sectionPath(section, null), workshopListTitle(locale, section), version === null)
          : null}
        {source(WORKSHOP_WIKI_PATH, translate(workshopMessages, locale, 'workshopHome'), version === null && section === 'home')}
      </section>
    );

    return (
      <footer className="c-page-sources">
        <nav aria-label={translate(messages, locale, 'label')}>
          {documents.length === 0 ? null : (
            <section>
              {documents.map(({ path, label }) => path === null ? null : (
                <a key={path} href={path} type="text/markdown">{label}</a>
              ))}
            </section>
          )}
          <section>
            <h2>{translate(messages, locale, 'versions')}</h2>
            {versions.map((key) => source(sectionPath(section, key), VERSION_LABELS[key], key === version))}
          </section>
          {/* A builtin page is stored for both states of Workshop browsing; a Workshop page exists in one. */}
          {version === null ? community : <WorkshopBrowsingGate>{community}</WorkshopBrowsingGate>}
        </nav>
      </footer>
    );
  }));
}
