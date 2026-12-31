'use client';

import type { Route } from 'next';
import { ArrowUpRight } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import {
  EntryInfoDescription,
  EntryInfoRelease,
  EntryInfoSection,
  EntryInfoWork,
} from '@daoyuan/modal/entry-info';
import { DocumentLink } from '@daoyuan/ui/document-link';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { workshopListPathOfPackage } from '@daoyuan/content/wiki-dataset/routes';
import { workshopPackagePagePath } from '@daoyuan/content/workshop-identity';

import { messages } from './messages';
import { workshopEntryRelease, type WorkshopEntryView } from './workshop-entry';

const NEW_TAB_PROPS = { target: '_blank', rel: 'noopener noreferrer' } as const;

/**
 * What a Workshop entry's info card holds: its description; its package, the
 * name linked to its kind's list narrowed to that package and an arrow to
 * Workshop's own package page; the release its document was written from; and
 * the entries it cites. An embed leaves its host page alone and opens every
 * link in a new tab.
 */
export function WorkshopProvenance({
  entry,
  showsDescription,
  openInNewTab = false,
}: {
  entry: WorkshopEntryView;
  showsDescription: boolean;
  openInNewTab?: boolean;
}) {
  const t = useTranslations(messages);
  const { packageId, packageTitle, packageCover = null, document, citations = [] } = entry;
  const release = workshopEntryRelease(entry);
  const packageList = workshopListPathOfPackage(document.kind, packageId);
  const newTab = openInNewTab ? NEW_TAB_PROPS : {};
  return (
    <>
      {showsDescription && document.summary ? <EntryInfoDescription>{document.summary}</EntryInfoDescription> : null}
      <EntryInfoWork
        packageId={packageId}
        title={packageTitle}
        cover={packageCover}
        name={openInNewTab ? (
          <DocumentLink href={packageList} {...newTab}>{packageTitle}</DocumentLink>
        ) : (
          <IntentPrefetchLink href={packageList as Route} prefetchMode="full">{packageTitle}</IntentPrefetchLink>
        )}
        action={(
          // Workshop's own package page belongs to the Workshop Worker: a plain document link.
          <DocumentLink
            href={workshopPackagePagePath(packageId)}
            aria-label={t('openInWorkshop')}
            title={t('openInWorkshop')}
            {...newTab}
          >
            <ArrowUpRight aria-hidden="true" />
          </DocumentLink>
        )}
      />
      {release !== undefined ? <EntryInfoRelease version={release} /> : null}
      {citations.length > 0 ? (
        <EntryInfoSection label={t('references')} count={citations.length}>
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
        </EntryInfoSection>
      ) : null}
    </>
  );
}
