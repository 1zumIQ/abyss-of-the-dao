'use client';

import type { Route } from 'next';
import { ExternalLink } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import type { WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import { workshopPackagePagePath, workshopPackagePath } from '@daoyuan/content/wiki-dataset/routes';

import { messages } from './messages';

/** Marks content as Workshop-published, so it is never mistaken for builtin content. */
export function WorkshopSourceBadge() {
  const t = useTranslations(messages);
  return <Badge variant="secondary">{t('workshopSource')}</Badge>;
}

/** Workshop's own package page, owned by the Workshop Worker: a plain document link. */
export function WorkshopPackagePageLink({
  packageId,
  className,
  openInNewTab = false,
}: {
  packageId: string;
  className?: string;
  openInNewTab?: boolean;
}) {
  const t = useTranslations(messages);
  return (
    <a href={workshopPackagePagePath(packageId)} className={className} {...newTabProps(openInNewTab)}>
      {t('openInWorkshop')}
      <ExternalLink aria-hidden="true" className="c-workshop-dataset__link-icon" />
    </a>
  );
}

/** An embed leaves its host page alone and opens Wiki or Workshop pages in a new tab. */
function newTabProps(openInNewTab: boolean) {
  return openInNewTab ? { target: '_blank', rel: 'noopener noreferrer' } : {};
}

function joinedOrNone(values: readonly string[], none: string): string {
  return values.length > 0 ? values.join('、') : none;
}

/** Aliases, keywords and the kind's own facts: open character facets or the Lore category. */
export function WorkshopEntryFacts({ document, className = '' }: { document: WikiEntryDocument; className?: string }) {
  const t = useTranslations(messages);
  const facts: Array<readonly [string, string]> = [
    [t('aliases'), joinedOrNone(document.aliases, t('none'))],
    [t('keywords'), joinedOrNone(document.keywords, t('none'))],
    ...(document.kind === 'lore'
      ? [[t('category'), document.category] as const]
      : Object.entries(document.facets)),
  ];
  return (
    <dl className={`c-info-grid ${className}`.trim()} aria-label={t('entryProperties')}>
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The entry's package, source release and Workshop page. */
export function WorkshopProvenance({
  packageId,
  packageTitle,
  document,
  openInNewTab = false,
}: {
  packageId: string;
  packageTitle: string;
  document: WikiEntryDocument;
  openInNewTab?: boolean;
}) {
  const t = useTranslations(messages);
  const source = document.sources[0];
  return (
    <section className="c-workshop-dataset__provenance" aria-label={t('provenance')}>
      <dl className="c-info-grid">
        <div>
          <dt>{t('provenance')}</dt>
          <dd><WorkshopSourceBadge /></dd>
        </div>
        <div>
          <dt>{t('package')}</dt>
          <dd>
            {openInNewTab ? (
              <a href={workshopPackagePath(packageId)} {...newTabProps(true)}>{packageTitle}</a>
            ) : (
              <IntentPrefetchLink href={workshopPackagePath(packageId) as Route} prefetchMode="full">
                {packageTitle}
              </IntentPrefetchLink>
            )}
          </dd>
        </div>
        {source?.kind === 'workshop' ? (
          <div>
            <dt>{t('sourceRelease')}</dt>
            <dd>{source.version}</dd>
          </div>
        ) : null}
      </dl>
      <WorkshopPackagePageLink
        packageId={packageId}
        className="c-workshop-dataset__workshop-link"
        openInNewTab={openInNewTab}
      />
    </section>
  );
}
