'use client';

import type { Route } from 'next';
import { ExternalLink } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { workshopListPathOfPackage, workshopPackagePagePath } from '@daoyuan/content/wiki-dataset/routes';

import { messages } from './messages';
import type { WorkshopEntryView } from './workshop-entry';

const NEW_TAB_PROPS = { target: '_blank', rel: 'noopener noreferrer' } as const;

/**
 * A Workshop entry's provenance as facts of its entry's facts grid: its
 * package, linked to its kind's list narrowed to that package and to
 * Workshop's own package page, then the release its document was written
 * from. An embed leaves its host page alone and opens both in a new tab.
 */
export function WorkshopProvenanceFacts({
  entry: { packageId, packageTitle, document },
  openInNewTab = false,
}: {
  entry: WorkshopEntryView;
  openInNewTab?: boolean;
}) {
  const t = useTranslations(messages);
  const source = document.sources[0];
  const packageList = workshopListPathOfPackage(document.kind, packageId);
  const newTab = openInNewTab ? NEW_TAB_PROPS : {};
  return (
    <>
      <div>
        <dt>{t('package')}</dt>
        <dd>
          {openInNewTab ? (
            <a href={packageList} {...newTab}>{packageTitle}</a>
          ) : (
            <IntentPrefetchLink href={packageList as Route} prefetchMode="full">{packageTitle}</IntentPrefetchLink>
          )}
          {' '}
          {/* Workshop's own package page belongs to the Workshop Worker: a plain document link. */}
          <a
            href={workshopPackagePagePath(packageId)}
            aria-label={t('openInWorkshop')}
            title={t('openInWorkshop')}
            {...newTab}
          >
            <ExternalLink aria-hidden="true" className="inline size-3.5" />
          </a>
        </dd>
      </div>
      {source?.kind === 'workshop' ? (
        <div>
          <dt>{t('sourceRelease')}</dt>
          <dd>{source.version}</dd>
        </div>
      ) : null}
    </>
  );
}
