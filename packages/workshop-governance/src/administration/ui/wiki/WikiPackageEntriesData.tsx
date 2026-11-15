'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import type { WikiPackageEntriesView } from '@daoyuan/workshop-governance/administration/domain';
import {
  packageGovernanceRoute,
  wikiEntryAdministrationRoute,
  wikiPackageAdministrationRoute,
} from '@daoyuan/workshop-governance/administration/routes';

import { AdministrationPage } from '../admin-page';
import { AdministrationDataState } from '../data/AdministrationDataState';
import { messages as dataMessages } from '../data/messages';
import { useWikiPackageEntries } from './client';
import { messages } from './messages';

function WikiPackageEntries({ view }: Readonly<{ view: WikiPackageEntriesView }>) {
  const t = useTranslations(messages);
  return (
    <section className="l-stack">
      <h2 className="c-rowlist__name c-mono">{view.packageId}</h2>
      {view.withdrawn ? <p className="c-feedback-text" data-tone="error">{t('packages.withdrawn')}</p> : null}
      {view.release === null ? (
        <div className="c-empty"><p className="c-empty__title">{t('packages.noRelease')}</p></div>
      ) : (
        <>
          <p className="c-rowlist__id">
            {view.release.displayName} · {t('packages.release', { version: view.release.version })}
          </p>
          {view.entries.length === 0 ? (
            <div className="c-empty"><p className="c-empty__title">{t('packages.empty')}</p></div>
          ) : (
            <div className="c-rowlist">
              {view.entries.map((entry) => (
                <div className="c-rowlist__row" key={entry.entryId}>
                  <div className="c-rowlist__main">
                    <div className="c-rowlist__title">
                      <h3 className="c-rowlist__name">{entry.head?.title ?? entry.name ?? entry.entryId}</h3>
                      <Badge variant="outline">{t(`kind.${entry.kind}`)}</Badge>
                      {entry.head === null ? (
                        <Badge variant="secondary">{t('packages.noPage')}</Badge>
                      ) : (
                        <>
                          <Badge variant={entry.head.visibility === 'listed' ? 'default' : 'secondary'}>
                            {t(`visibility.${entry.head.visibility}`)}
                          </Badge>
                          <Badge variant="outline">{t(`author.${entry.head.contentAuthor}`)}</Badge>
                          {entry.head.sourceCurrent
                            ? null
                            : <Badge variant="secondary">{t('packages.sourceAdvanced')}</Badge>}
                        </>
                      )}
                    </div>
                    <p className="c-rowlist__id c-mono">{entry.name ?? ''} · {entry.entryId}</p>
                  </div>
                  <div className="c-rowlist__actions">
                    <Button asChild variant="outline">
                      <NavigationLink href={wikiEntryAdministrationRoute(entry.entryId)}>
                        {entry.head === null ? t('packages.write') : t('packages.edit')}
                      </NavigationLink>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function WikiPackageEntriesData({ packageId }: Readonly<{ packageId: string }>) {
  const t = useTranslations(messages);
  const dataCopy = useTranslations(dataMessages);
  const state = useWikiPackageEntries(packageId);
  return (
    <AdministrationPage lead={t('packages.lead')} section="packages" title={t('packages.title')}>
      <AdministrationDataState
        loadingDescription={t('packages.loadingDescription')}
        loadingTitle={t('packages.loadingTitle')}
        missing={{
          title: dataCopy('administrationmissing.workTitle'),
          requested: packageId,
          back: { href: packageGovernanceRoute(), label: dataCopy('administrationmissing.backToWorks') },
        }}
        returnTo={wikiPackageAdministrationRoute(packageId)}
        state={state}
      >
        {(view) => <WikiPackageEntries view={view} />}
      </AdministrationDataState>
    </AdministrationPage>
  );
}
