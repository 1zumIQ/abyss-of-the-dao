'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { Badge } from '@daoyuan/ui/badge';
import { availabilityBadgeVariant } from '@daoyuan/workshop-client/static-ui';
import { ReturnLink } from '@daoyuan/workshop-client/shell/ReturnLink';
import { Button } from '@daoyuan/ui/button';
import { publisherAdministrationListRoute } from '@daoyuan/workshop-governance/administration/routes';
import type { ReactNode } from 'react';

import {
  WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
  type WorkshopPublisherDetailReadModelV1,
  type WorkshopPublisherPunishmentHistoryReadModelV1,
  type WorkshopPublisherReleaseHistoryReadModelV1,
  type WorkshopPublisherRoleHistoryReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';

import { PackageModerationAction } from './actions/package-moderation-action';
import { PublisherSecurityActions } from './actions/publisher-security-actions';
import {
  formatAdministrationDateTime,
  roleLabel,
  statusBadgeVariant,
  statusLabel,
} from './format';

type ReleaseItem = WorkshopPublisherReleaseHistoryReadModelV1['items'][number];

type PackageReleaseGroup = Readonly<{
  packageRecordId: string;
  packageId: string;
  availability: ReleaseItem['availability'];
  availabilityRevision: ReleaseItem['availabilityRevision'];
  availabilityUpdatedAt: ReleaseItem['availabilityUpdatedAt'];
  releases: readonly ReleaseItem[];
}>;

function groupPackageReleases(items: readonly ReleaseItem[]): PackageReleaseGroup[] {
  const groups = new Map<string, {
    packageRecordId: string;
    packageId: string;
    availability: ReleaseItem['availability'];
    availabilityRevision: ReleaseItem['availabilityRevision'];
    availabilityUpdatedAt: ReleaseItem['availabilityUpdatedAt'];
    releases: ReleaseItem[];
  }>();
  for (const item of items) {
    const current = groups.get(item.packageRecordId);
    if (current) {
      if (
        current.packageId !== item.packageId
        || current.availability !== item.availability
        || current.availabilityRevision !== item.availabilityRevision
        || current.availabilityUpdatedAt !== item.availabilityUpdatedAt
      ) {
        throw new TypeError(
          'Publisher release history contains inconsistent package availability tokens',
        );
      }
      current.releases.push(item);
    } else {
      groups.set(item.packageRecordId, {
        packageRecordId: item.packageRecordId,
        packageId: item.packageId,
        availability: item.availability,
        availabilityRevision: item.availabilityRevision,
        availabilityUpdatedAt: item.availabilityUpdatedAt,
        releases: [item],
      });
    }
  }
  return [...groups.values()];
}

function EmptyHistory({ children }: Readonly<{ children: string }>) {
  return <p className="c-empty-note">{children}</p>;
}

export function PublisherDetail({
  actionsDisabled = false,
  publisher,
  punishments,
  releases,
  roleHistory,
  pagers,
  onReadModelChanged,
}: Readonly<{
  actionsDisabled?: boolean;
  publisher: WorkshopPublisherDetailReadModelV1;
  punishments: WorkshopPublisherPunishmentHistoryReadModelV1;
  releases: WorkshopPublisherReleaseHistoryReadModelV1;
  roleHistory: WorkshopPublisherRoleHistoryReadModelV1;
  onReadModelChanged?: () => void | Promise<unknown>;
  pagers: Readonly<{
    punishments: ReactNode;
    releases: ReactNode;
    roles: ReactNode;
  }>;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const packageGroups = groupPackageReleases(releases.items);

  return (
    <>
      <div>
        <Button asChild variant="ghost">
          <ReturnLink href={publisherAdministrationListRoute()}>{translateCopy("returnToPublishers")}</ReturnLink>
        </Button>
      </div>
      <section className="c-panel">
        <div className="c-panel__body l-stack">
          <div className="c-admin-detail-head">
            <div className="c-admin-detail-head__copy">
              <h2>{publisher.displayName}</h2>
              <p className="c-muted">@{publisher.username}</p>
              <p className="c-admin-detail-head__id c-mono">{publisher.publisherId}</p>
            </div>
            <div className="c-admin-badges">
              <Badge variant={statusBadgeVariant(publisher.status)}>
                {statusLabel(publisher.status, locale)}
              </Badge>
              {publisher.roles.map((publisherRole) => (
                <Badge key={publisherRole} variant="outline">{roleLabel(publisherRole, locale)}</Badge>
              ))}
            </div>
          </div>
          <dl className="c-admin-fact-grid">
            <div className="c-admin-fact-grid__item">
              <dt>{translateCopy("package")}</dt>
              <dd>{publisher.packageCount}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>{translateCopy("publishedPackages")}</dt>
              <dd>{publisher.publishedPackageCount}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>{translateCopy("publishedVersion")}</dt>
              <dd>{publisher.releaseCount}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>{translateCopy("created")}</dt>
              <dd>{formatAdministrationDateTime(publisher.createdAt, locale)}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>{translateCopy("recentActivity")}</dt>
              <dd>{formatAdministrationDateTime(publisher.lastSeenAt, locale)}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section aria-labelledby="publisher-security-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="publisher-security-title">{translateCopy("accountAndPermissions")}</h2>
          <span className="c-panel__meta">{translateCopy("bansAndRoleChanges")}</span>
        </div>
        <div className="c-panel__body l-stack">
          <PublisherSecurityActions
            disabled={actionsDisabled}
            onReadModelChanged={onReadModelChanged}
            publisher={publisher}
          />
        </div>
      </section>

      <section aria-labelledby="publisher-package-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="publisher-package-title">{translateCopy("publishedContent")}</h2>
          <span className="c-panel__meta">{translateCopy("versionRecordsGroupedByPackage")}</span>
        </div>
        <div className="c-panel__body l-stack">
          {packageGroups.length === 0 ? (
            <EmptyHistory>{translateCopy("thisPublisherHasNoPublishedVersions")}</EmptyHistory>
          ) : (
            <div className="c-rowlist">
              {packageGroups.map((group) => (
                <div className="c-rowlist__row" key={group.packageRecordId}>
                  <div className="c-rowlist__main">
                    <div className="c-rowlist__title">
                      <h3 className="c-rowlist__name c-mono" title={group.packageId}>{group.packageId}</h3>
                      <Badge
                        variant={availabilityBadgeVariant(group.availability)}
                      >
                        {group.availability === 'available' ? translateCopy("available") : translateCopy("unlisted")}
                      </Badge>
                    </div>
                    <dl className="c-admin-facts">
                      <div className="c-admin-facts__item">
                        <dt>{translateCopy("statusUpdated")}</dt>
                        <dd>{formatAdministrationDateTime(group.availabilityUpdatedAt, locale)}</dd>
                      </div>
                      {group.availability === 'withdrawn' ? (
                        <div className="c-admin-facts__item">
                          <dt>{translateCopy("unlistedAt")}</dt>
                          <dd>{formatAdministrationDateTime(group.availabilityUpdatedAt, locale)}</dd>
                        </div>
                      ) : null}
                    </dl>
                    <ul className="c-admin-releases">
                      {group.releases.map((release) => (
                        <li
                          className="c-admin-releases__item"
                          key={`${release.packageId}:${release.version}:${release.publishedAt}`}
                        >
                          <span>v{release.version}</span>
                          <time dateTime={release.publishedAt}>
                            {formatAdministrationDateTime(release.publishedAt, locale)}
                          </time>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="c-rowlist__actions">
                    <PackageModerationAction
                      availability={group.availability}
                      availabilityRevision={group.availabilityRevision}
                      availabilityUpdatedAt={group.availabilityUpdatedAt}
                      disabled={actionsDisabled}
                      onReadModelChanged={onReadModelChanged}
                      packageId={group.packageId}
                      packageRecordId={group.packageRecordId}
                      work={{
                        title: group.packageId,
                        publisherName: publisher.displayName,
                        packageType: 'mod',
                        latestVersion: group.releases[0]!.version,
                        releaseCount: group.releases.length,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
          {pagers.releases}
        </div>
      </section>

      <section aria-labelledby="publisher-punishment-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="publisher-punishment-title">{translateCopy("penaltyHistory")}</h2>
          <span className="c-panel__meta">{translateCopy("earlyRecordsMayNotContainReasonsButAllStatus")}</span>
        </div>
        <div className="c-panel__body l-stack">
          {punishments.items.length === 0 ? (
            <EmptyHistory>{translateCopy("noPenaltyRecords")}</EmptyHistory>
          ) : (
            <ol className="c-admin-audit">
              {punishments.items.map((item) => (
                <li className="c-admin-audit__item" key={item.eventId}>
                  <div className="c-admin-audit__head">
                    <strong>{statusLabel(item.previousStatus, locale)} → {statusLabel(item.nextStatus, locale)}</strong>
                    <time dateTime={item.occurredAt}>
                      {formatAdministrationDateTime(item.occurredAt, locale)}
                    </time>
                  </div>
                  <p className="c-admin-audit__reason">{item.reason ?? translateCopy("publisherdetail.noReasonSavedInHistoricalRecord")}</p>
                  <p className="c-admin-audit__actor c-mono">
                    {translateCopy("operator")}{item.actorPublisherId ?? translateCopy("publisherdetail.systemOrRemovedIdentity")}
                  </p>
                </li>
              ))}
            </ol>
          )}
          {pagers.punishments}
        </div>
      </section>

      <section aria-labelledby="publisher-role-history-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="publisher-role-history-title">{translateCopy("permissionChangeHistory")}</h2>
          <span className="c-panel__meta">{translateCopy("grantsRevocationsAndInitialGrantsAtAccountCreationHave")}</span>
        </div>
        <div className="c-panel__body l-stack">
          {roleHistory.items.length === 0 ? (
            <EmptyHistory>{translateCopy("noRoleRecords")}</EmptyHistory>
          ) : (
            <ol className="c-admin-audit">
              {roleHistory.items.map((item) => (
                <li className="c-admin-audit__item" key={item.eventId}>
                  <div className="c-admin-audit__head">
                    <strong>
                      {item.action === 'bootstrap'
                        ? translateCopy("publisherdetail.initialGrantOf", { value1: String(roleLabel(item.role, locale)) })
                        : `${item.action === 'granted' ? translateCopy("publisherdetail.grant") : translateCopy("publisherdetail.revoke")}${roleLabel(item.role, locale)}`}
                    </strong>
                    <time dateTime={item.occurredAt}>
                      {formatAdministrationDateTime(item.occurredAt, locale)}
                    </time>
                  </div>
                  <p className="c-admin-audit__reason">{item.reason ?? translateCopy("publisherdetail.noReasonSavedInHistoricalRecord")}</p>
                  <p className="c-admin-audit__actor c-mono">
                    {translateCopy("operator")}{item.actorPublisherId ?? (
                      item.action === 'bootstrap'
                        ? translateCopy("publisherdetail.systemBootstrap")
                        : item.reason === WORKSHOP_OPERATOR_ROLE_GRANT_REASON
                          ? translateCopy("publisherdetail.cliOperations")
                          : translateCopy("publisherdetail.systemOrRemovedIdentity")
                    )}
                  </p>
                </li>
              ))}
            </ol>
          )}
          {pagers.roles}
        </div>
      </section>
    </>
  );
}
