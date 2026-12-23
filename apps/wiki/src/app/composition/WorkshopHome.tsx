import 'server-only';

import type { Route } from 'next';
import { notFound } from 'next/navigation';
import { WIKI_ENTRY_KINDS, type WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import {
  WORKSHOP_WIKI_PATH,
  workshopEntryPath,
  workshopListPath,
  workshopListPathOfPackage,
} from '@daoyuan/content/wiki-dataset/routes';
import { groupWorkshopEntries, type WikiWorkshopEntryGroup } from '@daoyuan/content/wiki-dataset/workshop-groups';
import { workshopPackagePagePath } from '@daoyuan/content/workshop-identity';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { parseLocale, translate, type Locale } from '@daoyuan/i18n/core';
import { localizedPathname } from '@daoyuan/i18n/routing';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import * as Effect from 'effect/Effect';

import { workshopListTitle } from '@/features/workshop-dataset/breadcrumbs';
import { messages } from '@/features/workshop-dataset/messages';
import { wikiWorkshopDatasets } from '@/platform/catalog';
import { ReaderSeparator } from '@/shared/shell/ReaderSeparator';
import { messages as workshopMessages } from '@/shared/workshop/messages';

import { PageSources } from './PageSources';
import { WikiRouteHeader } from './WikiRouteHeader';
import type { WorkshopListRouteParams } from './workshop-list-route';

/**
 * `/vws`: the Workshop as a source of Wiki content, by package. A package's
 * anchor is its ID, so packages that share a title stay apart and a link to
 * one survives a rename. Managing and installing packages is the Workshop
 * application's; each package links to its page there.
 */
export function WorkshopHome({ params }: { params: Promise<WorkshopListRouteParams> }) {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale);
    if (!locale) notFound();
    const [characters, lore] = yield* Effect.all([
      portStep(() => wikiWorkshopDatasets.findIndex('character')),
      portStep(() => wikiWorkshopDatasets.findIndex('lore')),
    ], { concurrency: 'unbounded' });
    const counts = { character: characters?.characters.length ?? 0, lore: lore?.lore.length ?? 0 };
    const groups = groupWorkshopEntries({ characters, lore }, WIKI_ENTRY_KINDS);

    return (
      <WikiRouteHeader section={null}>
        <main className="l-app-shell c-character-detail c-workshop-home" aria-labelledby="workshop-home-title">
          <div className="c-character-detail__stage">
            <div className="c-character-detail__reader-panel">
              <div className="c-character-detail__hero">
                <div className="c-character-detail__title-stack">
                  <div className="c-character-detail__title-row">
                    <h1 id="workshop-home-title">{translate(messages, locale, 'workshopHome')}</h1>
                  </div>
                  <p>{translate(messages, locale, 'homeIntroduction')}</p>
                </div>
              </div>
              <ReaderSeparator />
              <ul className="c-workshop-home__links">
                {WIKI_ENTRY_KINDS.map((kind) => (
                  <li key={kind}>
                    <WikiPageLink locale={locale} path={workshopListPath(kind)}>{workshopListTitle(locale, kind)}</WikiPageLink>
                    {' '}
                    <span>{counts[kind]}</span>
                  </li>
                ))}
              </ul>
              {groups.length === 0 ? <p>{translate(messages, locale, 'noWorkshopEntries')}</p> : null}
              {groups.map((group) => <PackageSection key={group.packageId} locale={locale} group={group} />)}
            </div>
            <PageSources locale={locale} page={WORKSHOP_WIKI_PATH} section="home" version={null} />
          </div>
        </main>
      </WikiRouteHeader>
    );
  }));
}

function WikiPageLink({ locale, path, children }: Readonly<{ locale: Locale; path: string; children: string }>) {
  return (
    <IntentPrefetchLink href={localizedPathname(path, locale) as Route} prefetchMode="full">{children}</IntentPrefetchLink>
  );
}

function PackageSection({ locale, group: { packageId, title, sections } }: Readonly<{ locale: Locale; group: WikiWorkshopEntryGroup }>) {
  return (
    <section id={packageId} className="c-workshop-home__package" aria-labelledby={`${packageId}-title`}>
      <h2 id={`${packageId}-title`}>{title}</h2>
      <p>
        <code>{packageId}</code>
        {/* Workshop's own package page belongs to the Workshop Worker: a plain document link. */}
        <a href={workshopPackagePagePath(packageId)}>{translate(workshopMessages, locale, 'openInWorkshop')}</a>
      </p>
      {WIKI_ENTRY_KINDS.filter((kind) => sections[kind].size > 0).map((kind) => (
        <PackageEntries key={kind} locale={locale} packageId={packageId} kind={kind} categories={sections[kind]} />
      ))}
    </section>
  );
}

function PackageEntries({ locale, packageId, kind, categories }: Readonly<{
  locale: Locale;
  packageId: string;
  kind: WikiEntryKind;
  categories: WikiWorkshopEntryGroup['sections'][WikiEntryKind];
}>) {
  return (
    <>
      <h3>
        <WikiPageLink locale={locale} path={workshopListPathOfPackage(kind, packageId)}>{workshopListTitle(locale, kind)}</WikiPageLink>
      </h3>
      {[...categories].map(([category, entries]) => (
        <div key={category}>
          {category ? <h4>{category}</h4> : null}
          <ul className="c-workshop-home__links">
            {entries.map(({ id, title }) => (
              <li key={id}><WikiPageLink locale={locale} path={workshopEntryPath(kind, id)}>{title}</WikiPageLink></li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}
