'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import type { MobileShellSearchRegistration } from '@daoyuan/ui/mobile-shell';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import type {
  WikiPackageEntriesFilter,
  WikiPackageEntriesView,
} from '@daoyuan/workshop-governance/administration/domain';
import {
  wikiEntryAdministrationRoute,
  wikiPackageAdministrationRoute,
} from '@daoyuan/workshop-governance/administration/routes';

import {
  AdministrationEmptyResults,
  AdministrationFilter,
  AdministrationList,
  AdministrationSearchField,
  AdministrationStackRow,
  AdministrationToolbar,
} from '../administration-list';
import { WorkFrame } from '../work-head';
import { messages } from './messages';
import './wiki.css';

type WikiPackageEntry = WikiPackageEntriesView['entries'][number];

/** The name a row shows: its Wiki page's title, else its name in the release. */
function entryTitle(entry: WikiPackageEntry): string {
  return entry.head?.title ?? entry.name ?? entry.entryId;
}

function searchable(text: string): string {
  return text.normalize('NFC').toLocaleLowerCase();
}

/** Whether an entry passes the tab's search, kind and Show filter. */
function shownByFilter(entry: WikiPackageEntry, query: WikiPackageEntriesFilter): boolean {
  if (query.kind !== 'all' && entry.kind !== query.kind) return false;
  if (query.show === 'no-page' && entry.head !== null) return false;
  if (query.show === 'older-release' && (entry.head === null || entry.head.sourceCurrent)) return false;
  if (query.search === '') return true;
  const needle = searchable(query.search);
  return [entry.head?.title, entry.name].some((text) => (
    text !== null && text !== undefined && searchable(text).includes(needle)
  ));
}

/**
 * A work's Wiki entries: the work's head and tabs, then the entries of its highest available
 * release with their Wiki pages, a search, and Kind and Show filters that apply on pick.
 */
export function PackageWikiEntries({
  actionsDisabled = false,
  onReadModelChanged,
  query,
  search,
  view,
}: Readonly<{
  actionsDisabled?: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  query: WikiPackageEntriesFilter;
  search: MobileShellSearchRegistration;
  view: WikiPackageEntriesView;
}>) {
  const t = useTranslations(messages);
  const pkg = view.package;
  const href = (next: Partial<WikiPackageEntriesFilter>) => (
    wikiPackageAdministrationRoute(pkg.packageRecordId, { ...query, ...next })
  );
  const filtered = query.search !== '' || query.kind !== 'all' || query.show !== 'all';
  const rows = view.entries.filter((entry) => shownByFilter(entry, query));

  const page = (entry: WikiPackageEntry) => (
    <span className="c-admin-wiki-page" data-tone={entry.head?.visibility ?? 'none'}>
      {entry.head === null ? t('packages.noPage') : t(`visibility.${entry.head.visibility}`)}
    </span>
  );
  const action = (entry: WikiPackageEntry) => (
    <Button asChild size="sm" variant="outline">
      <NavigationLink
        aria-label={t(entry.head === null ? 'packages.writeEntry' : 'packages.editEntry', {
          title: entryTitle(entry),
        })}
        href={wikiEntryAdministrationRoute(entry.entryId)}
      >
        {entry.head === null ? t('packages.write') : t('packages.edit')}
      </NavigationLink>
    </Button>
  );

  return (
    <div className="c-admin-detail">
      <WorkFrame
        actionsDisabled={actionsDisabled}
        current="wiki"
        onReadModelChanged={onReadModelChanged}
        pkg={pkg}
      />

      <section aria-label={t('packages.title')} className="c-wiki-stack" data-search-hint="false">
        {view.release === null ? (
          <div className="c-empty"><p className="c-empty__title">{t('packages.noRelease')}</p></div>
        ) : view.entries.length === 0 ? (
          <div className="c-empty"><p className="c-empty__title">{t('packages.empty')}</p></div>
        ) : (
          <>
            <AdministrationToolbar>
              <AdministrationSearchField search={search} />
              <AdministrationFilter
                label={t('packages.kind')}
                options={[
                  { value: 'all', label: t('packages.all'), href: href({ kind: 'all' }) },
                  { value: 'character', label: t('kind.character'), href: href({ kind: 'character' }) },
                  { value: 'lore', label: t('kind.lore'), href: href({ kind: 'lore' }) },
                ]}
                value={query.kind}
              />
              <AdministrationFilter
                label={t('packages.show')}
                options={[
                  { value: 'all', label: t('packages.all'), href: href({ show: 'all' }) },
                  { value: 'no-page', label: t('packages.noPage'), href: href({ show: 'no-page' }) },
                  { value: 'older-release', label: t('packages.olderRelease'), href: href({ show: 'older-release' }) },
                ]}
                value={query.show}
              />
              <span className="c-admin-toolbar__count" role="status">
                {t('packages.shown', { version: view.release.version, count: rows.length })}
              </span>
            </AdministrationToolbar>
            {rows.length === 0 ? (
              <AdministrationEmptyResults
                clearHref={filtered ? wikiPackageAdministrationRoute(pkg.packageRecordId) : null}
                description={t('packages.noMatchesDescription')}
                title={t('packages.noMatches')}
              />
            ) : (
              <AdministrationList
                label={t('packages.title')}
                rows={rows.map((entry) => (
                  <AdministrationStackRow
                    key={entry.entryId}
                    context={t(`kind.${entry.kind}`)}
                    end={(
                      <Badge variant={entry.head?.visibility === 'listed' ? 'default' : 'secondary'}>
                        {entry.head === null ? t('packages.noPage') : t(`visibility.${entry.head.visibility}`)}
                      </Badge>
                    )}
                    href={wikiEntryAdministrationRoute(entry.entryId)}
                    title={entryTitle(entry)}
                    toneKey={entry.entryId}
                  />
                ))}
                table={(
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">{t('packages.entry')}</th>
                        <th scope="col">{t('packages.page')}</th>
                        <th scope="col">{t('packages.writtenBy')}</th>
                        <th scope="col">{t('packages.source')}</th>
                        <th data-cell="actions" scope="col">
                          <span className="sr-only">{t('packages.actions')}</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((entry) => (
                        <tr key={entry.entryId}>
                          <td data-cell="primary">
                            <div className="c-admin-ident__text">
                              <span className="c-admin-ident__title">{entryTitle(entry)}</span>
                              <span className="c-admin-ident__sub">{t(`kind.${entry.kind}`)}</span>
                            </div>
                          </td>
                          <td>{page(entry)}</td>
                          <td>{entry.head === null ? '—' : t(`author.${entry.head.contentAuthor}`)}</td>
                          <td>
                            {entry.head === null ? '—' : entry.head.sourceCurrent
                              ? t('packages.sourceCurrent')
                              : <span className="c-admin-table__warning">{t('packages.sourceAdvanced')}</span>}
                          </td>
                          <td data-cell="actions">
                            <div className="c-admin-table__actions">{action(entry)}</div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              />
            )}
          </>
        )}
      </section>
    </div>
  );
}
