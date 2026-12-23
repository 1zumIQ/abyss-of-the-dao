'use client';

import type { Route } from 'next';
import { ArrowUpRight } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { DocumentLink } from '@daoyuan/ui/document-link';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { workshopListPathOfPackage } from '@daoyuan/content/wiki-dataset/routes';
import { workshopPackagePagePath } from '@daoyuan/content/workshop-identity';

import { messages } from './messages';
import { workshopEntryRelease, type WorkshopEntryView } from './workshop-entry';

const NEW_TAB_PROPS = { target: '_blank', rel: 'noopener noreferrer' } as const;

/**
 * A Workshop entry's provenance, as its info action lists it: its package as
 * a tile, its name linked to its kind's list narrowed to that package and an
 * arrow to Workshop's own package page; the release its document was written
 * from, on one line; and the entries it cites, as chips. Labels are one word,
 * set apart from their values, so they never wrap. An embed leaves its host
 * page alone and opens every link in a new tab.
 */
export function WorkshopProvenance({
  entry,
  openInNewTab = false,
}: {
  entry: WorkshopEntryView;
  openInNewTab?: boolean;
}) {
  const t = useTranslations(messages);
  const { packageId, packageTitle, document, citations = [] } = entry;
  const release = workshopEntryRelease(entry);
  const packageList = workshopListPathOfPackage(document.kind, packageId);
  const newTab = openInNewTab ? NEW_TAB_PROPS : {};
  return (
    <dl className="c-workshop-provenance">
      <div className="c-workshop-provenance__package" data-mark={t('packageMark')}>
        <dt>{t('package')}</dt>
        <dd>
          {openInNewTab ? (
            <DocumentLink className="c-workshop-provenance__package-name" href={packageList} {...newTab}>{packageTitle}</DocumentLink>
          ) : (
            <IntentPrefetchLink className="c-workshop-provenance__package-name" href={packageList as Route} prefetchMode="full">{packageTitle}</IntentPrefetchLink>
          )}
          {/* Workshop's own package page belongs to the Workshop Worker: a plain document link. */}
          <DocumentLink
            className="c-workshop-provenance__open"
            href={workshopPackagePagePath(packageId)}
            aria-label={t('openInWorkshop')}
            title={t('openInWorkshop')}
            {...newTab}
          >
            <ArrowUpRight aria-hidden="true" />
          </DocumentLink>
        </dd>
      </div>
      {release !== undefined ? (
        <div className="c-workshop-provenance__fact">
          <dt>{t('sourceRelease')}</dt>
          <dd><span className="c-workshop-provenance__version">{release}</span></dd>
        </div>
      ) : null}
      {citations.length > 0 ? (
        <div className="c-workshop-provenance__references">
          <dt data-count={citations.length}>{t('references')}</dt>
          <dd>
            <ul>
              {citations.map(({ title, path, version }) => (
                <li key={path}>
                  {openInNewTab ? (
                    <DocumentLink href={path} {...newTab}>{title}{version === undefined ? null : <span>{version}</span>}</DocumentLink>
                  ) : (
                    <IntentPrefetchLink href={path as Route} prefetchMode="full">
                      {title}
                      {version === undefined ? null : <span>{version}</span>}
                    </IntentPrefetchLink>
                  )}
                </li>
              ))}
            </ul>
          </dd>
        </div>
      ) : null}
    </dl>
  );
}
