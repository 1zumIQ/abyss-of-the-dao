'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { Badge } from '@daoyuan/ui/badge';
import { availabilityBadgeVariant, packageTypeBadgeVariant } from '@daoyuan/workshop-client/static-ui';
import { Button } from '@daoyuan/ui/button';
import type { ReactNode } from 'react';

import type {
  WorkshopPackageReleaseGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import { returnToEarlierEntry } from '@daoyuan/workshop-client/browser/return-navigation';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';

import { packageGovernanceRoute } from '@daoyuan/workshop-governance/administration/routes';
import { ReleaseModerationAction } from './actions/release-moderation-action';
import { formatAdministrationDateTime } from './format';

export function ReleaseGovernance({
  actionsDisabled = false,
  onReadModelChanged,
  pager,
  releases,
}: Readonly<{
  actionsDisabled?: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  pager?: ReactNode;
  releases: WorkshopPackageReleaseGovernanceReadModelV1;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const pkg = releases.package;

  return (
    <>
      <section className="c-panel">
        <div className="c-panel__body l-stack">
          <div className="c-admin-detail-head">
            <div className="c-admin-detail-head__copy">
              <h2 className="c-mono">{pkg.packageId}</h2>
              <p className="c-admin-detail-head__id">
                {pkg.ownerPublisherId === null
                  ? translateCopy("packagegovernance.officialPlatformContent")
                  : translateCopy("cleanuprow.publisher", { value1: String(pkg.ownerPublisherId) })}
              </p>
            </div>
            <div className="c-admin-badges">
              <Badge variant={packageTypeBadgeVariant(pkg.packageType)}>
                {pkg.packageType === 'dlc' ? translateCopy("officialDlc") : translateCopy("communityMod")}
              </Badge>
              <Badge
                variant={availabilityBadgeVariant(pkg.availability)}
              >
                {pkg.availability === 'available' ? translateCopy("releasegovernance.packageAvailable") : translateCopy("releasegovernance.packageUnlisted")}
              </Badge>
            </div>
          </div>
          <dl className="c-admin-fact-grid">
            <div className="c-admin-fact-grid__item">
              <dt>{translateCopy("firstPublication")}</dt>
              <dd>{formatAdministrationDateTime(pkg.firstPublishedAt, locale)}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>{translateCopy("packageStatusUpdated")}</dt>
              <dd>{formatAdministrationDateTime(pkg.availabilityUpdatedAt, locale)}</dd>
            </div>
          </dl>
          {pkg.availability === 'withdrawn' ? (
            <p className="c-workshop-notice" data-tone="neutral">
              {translateCopy("thisPackageIsUnlistedButEachPublishedVersionS")}</p>
          ) : null}
          <div>
            <Button asChild variant="ghost">
              <NavigationLink
                href={packageGovernanceRoute()}
                // The list keeps its filters and page in its own entry; return to it when present.
                onClick={(event) => { returnToEarlierEntry(event, packageGovernanceRoute()); }}
              >
                {translateCopy("returnToContentManagement")}</NavigationLink>
            </Button>
          </div>
        </div>
      </section>

      <section aria-labelledby="package-release-governance-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="package-release-governance-title">
            {translateCopy("publishedVersion")}</h2>
          <span className="c-panel__meta">{translateCopy("newestPublicationFirstManageEachVersionSeparately")}</span>
        </div>
        <div className="c-panel__body l-stack">
          {releases.items.length === 0 ? (
            <p className="c-empty-note">{translateCopy("thisPackageHasNoPublishedVersions")}</p>
          ) : (
            <div className="c-rowlist">
              {releases.items.map((release) => (
                <div className="c-rowlist__row" key={release.releaseId}>
                  <div className="c-rowlist__main">
                    <div className="c-rowlist__title">
                      <h3 className="c-rowlist__name">v{release.version}</h3>
                      <Badge
                        variant={availabilityBadgeVariant(release.availability)}
                      >
                        {release.availability === 'available' ? translateCopy("available") : translateCopy("releasegovernance.withdrawn")}
                      </Badge>
                    </div>
                    <p className="c-rowlist__id c-mono">{release.releaseId}</p>
                    <dl className="c-admin-facts">
                      <div className="c-admin-facts__item">
                        <dt>{translateCopy("publicationTime")}</dt>
                        <dd>{formatAdministrationDateTime(release.publishedAt, locale)}</dd>
                      </div>
                      <div className="c-admin-facts__item">
                        <dt>{translateCopy("statusUpdated2")}</dt>
                        <dd>{formatAdministrationDateTime(release.availabilityUpdatedAt, locale)}</dd>
                      </div>
                      <div className="c-admin-facts__item">
                        <dt>{translateCopy("withdrawnAt")}</dt>
                        <dd>
                          {release.yankedAt
                            ? formatAdministrationDateTime(release.yankedAt, locale)
                            : '—'}
                        </dd>
                      </div>
                    </dl>
                  </div>
                  <div className="c-rowlist__actions">
                    <ReleaseModerationAction
                      availability={release.availability}
                      availabilityRevision={release.availabilityRevision}
                      availabilityUpdatedAt={release.availabilityUpdatedAt}
                      disabled={actionsDisabled}
                      onReadModelChanged={onReadModelChanged}
                      packageId={pkg.packageId}
                      packageRecordId={pkg.packageRecordId}
                      releaseId={release.releaseId}
                      version={release.version}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
          {pager}
        </div>
      </section>
    </>
  );
}
