'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import type { ReactNode } from 'react';

import {
  formatPublishedDateCompact,
  packagePageRoute,
  publisherInitial,
} from '@daoyuan/registry/domain/presentation';
import type { PublicPackageListItemV1, PublicPublisherSummaryV1 } from '@daoyuan/registry/domain/contracts';
import { PackageCardMedia } from './PackageCardMedia';
import { PackageDownloadCount } from '@daoyuan/registry/ui/PackageDownloadCount';
import { PackageTags } from '@daoyuan/release-presentation/ui/PackageTags';
import { PackageTypeBadge } from '@daoyuan/release-presentation/ui/PackageTypeBadge';
import { PublisherIdentity } from './PublisherIdentity';

type PackageCardRelease = PublicPackageListItemV1['latestRelease'];

/**
 * What a card shows of a package. A directory item fits it as is; a preview of an unpublished Draft has no
 * publisher yet, so the publisher may be absent for either type.
 */
export type PackageCardItem = Readonly<{
  packageId: string;
  type: PublicPackageListItemV1['type'];
  publisher: PublicPublisherSummaryV1 | null;
  thumbnail: PublicPackageListItemV1['thumbnail'];
  latestRelease: Readonly<Omit<PackageCardRelease, 'tags'> & { tags: Readonly<PackageCardRelease['tags']> }>;
}>;

/** Cover widths of the directory's auto-filled columns. Its sidebar may be open or hidden, so each is that of the wider cards. */
const DIRECTORY_COVER_SIZES = [
  '(max-width: 40rem) calc(50vw - 1.5rem)',
  '(max-width: 45.75rem) calc(100vw - 15rem)',
  '(max-width: 49.25rem) calc((100vw - 2.75rem) / 2)',
  '(max-width: 64rem) calc((100vw - 15.75rem) / 2)',
  '(max-width: 80.25rem) calc((100vw - 19.5rem) / 3)',
  '(max-width: 96rem) calc((100vw - 20.25rem) / 4)',
  '(max-width: 111.75rem) calc((100vw - 21rem) / 5)',
  '17.5rem',
].join(', ');

interface PackageCardProps {
  item: PackageCardItem;
  downloadCount: number | null;
  action?: ReactNode;
  /** Installation status under the type badge on the cover; page composition supplies the shared state. */
  status?: ReactNode;
  /** Shows the cover's art without loading its image. */
  deferCover?: boolean;
  /**
 * Directory cards show publisher identity. Publisher pages already have that identity above, so false avoids
 * repeating it on every card.
 */
  showPublisher?: boolean;
}

export function PackageCard({
  item,
  action,
  downloadCount,
  status,
  deferCover = false,
  showPublisher = true,
}: PackageCardProps) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  const { version } = item.latestRelease;
  // Official DLC and publisher-less (official) packages carry the house seal; community work, its publisher's initial.
  const seal = item.type === 'dlc' || item.publisher === null
    ? t("d")
    : publisherInitial(item.publisher.currentDisplayName);
  const metadata = (
    <div className="c-pub-card__meta">
      {showPublisher ? <PublisherIdentity publisher={item.publisher} variant="compact" /> : null}
      <PackageDownloadCount count={downloadCount} format="full" />
      <time dateTime={item.latestRelease.publishedAt}>
        {formatPublishedDateCompact(item.latestRelease.publishedAt, locale)}
      </time>
    </div>
  );
  return (
    <article className="c-pub-card c-pub-card--gallery">
      <PackageCardMedia
        deferImage={deferCover}
        packageId={item.packageId}
        sizes={DIRECTORY_COVER_SIZES}
        seal={seal}
        thumbnail={item.thumbnail}
        title={item.latestRelease.displayName}
        version={version}
      >
        {/* The upper-left column: type on the first row, the version on the second, installation status under them.
            The placeholder art sets the version itself, so the version pill shows only over a visible thumbnail. */}
        <div className="c-pub-card__badges">
          <span className="c-pub-card__type">
            <PackageTypeBadge type={item.type} />
          </span>
          {item.thumbnail === null ? null : (
            <span className="c-pub-card__media-version" title={`v${version}`}>v{version}</span>
          )}
          {status}
        </div>
        <div className="c-pub-card__media-meta">{metadata}</div>
      </PackageCardMedia>
      <div className="c-pub-card__body">
        <div className="c-pub-card__header">
          <h2 className="c-pub-card__title">
            <IntentPrefetchLink href={packagePageRoute(item.packageId)} prefetchMode="full">
              {item.latestRelease.displayName}
            </IntentPrefetchLink>
          </h2>
        </div>
        <p className="c-pub-card__summary">{item.latestRelease.summary}</p>
        <PackageTags tags={item.latestRelease.tags} />
        <div className="c-pub-card__footer">
          {action ? <div className="c-pub-card__actions">{action}</div> : null}
        </div>
      </div>
    </article>
  );
}
