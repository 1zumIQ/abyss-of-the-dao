'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { availabilityBadgeVariant } from '@daoyuan/workshop-client/static-ui';
import type { ReactNode } from 'react';

import type {
  WorkshopPackageReleaseGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';

import { ReleaseModerationAction } from './actions/release-moderation-action';
import {
  AdministrationList,
  AdministrationRowMenu,
  AdministrationRowMenuCopy,
} from './administration-list';
import { formatAdministrationDateTime } from './format';
import { WorkFrame } from './work-head';

type ReleaseGovernanceItem = WorkshopPackageReleaseGovernanceReadModelV1['items'][number];

/**
 * One work's versions: the work's head with its own unlisting, its facts, the Versions and Wiki
 * tabs, then one row per version with its withdrawal and a ⋯ menu.
 */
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
  const status = (release: ReleaseGovernanceItem) => (
    <Badge variant={availabilityBadgeVariant(release.availability)}>
      {release.availability === 'available'
        ? translateCopy("available")
        : translateCopy("releasegovernance.withdrawn")}
    </Badge>
  );
  const action = (release: ReleaseGovernanceItem) => (
    <ReleaseModerationAction
      availability={release.availability}
      availabilityRevision={release.availabilityRevision}
      availabilityUpdatedAt={release.availabilityUpdatedAt}
      disabled={actionsDisabled}
      onReadModelChanged={onReadModelChanged}
      packageId={pkg.packageId}
      packageRecordId={pkg.packageRecordId}
      publishedAt={release.publishedAt}
      releaseId={release.releaseId}
      version={release.version}
      work={{ title: pkg.title, publisherName: pkg.publisher?.displayName ?? null }}
    >
      {(trigger) => (
        <Button
          aria-label={trigger.accessibleLabel}
          disabled={trigger.disabled}
          onClick={trigger.open}
          size="sm"
          type="button"
          variant="outline"
        >
          {trigger.label}
        </Button>
      )}
    </ReleaseModerationAction>
  );

  return (
    <div className="c-admin-detail">
      <WorkFrame
        actionsDisabled={actionsDisabled}
        current="versions"
        onReadModelChanged={onReadModelChanged}
        pkg={pkg}
      />

      <section aria-label={translateCopy("packagegovernance.versions")} className="l-stack">
        <p className="c-admin-section-lead">{translateCopy("releasegovernance.sectionLead")}</p>
        {releases.items.length === 0 ? (
          <p className="c-empty-note">{translateCopy("thisPackageHasNoPublishedVersions")}</p>
        ) : (
          <AdministrationList
            label={translateCopy("packagegovernance.versions")}
            rows={releases.items.map((release) => (
              <li key={release.releaseId}>
                <div className="c-admin-stack__row">
                  <span className="c-admin-stack__main">
                    <span className="c-admin-ident__title">v{release.version}</span>
                    <span className="c-admin-ident__sub">
                      {formatAdministrationDateTime(release.publishedAt, locale)}
                    </span>
                  </span>
                  <span className="c-admin-stack__end">
                    {status(release)}
                    {action(release)}
                  </span>
                </div>
              </li>
            ))}
            table={(
              <table>
                <thead>
                  <tr>
                    <th scope="col">{translateCopy("releasegovernance.version")}</th>
                    <th scope="col">{translateCopy("releasegovernance.published")}</th>
                    <th scope="col">{translateCopy("packagegovernance.status")}</th>
                    <th scope="col">{translateCopy("statusUpdated2")}</th>
                    <th data-cell="actions" scope="col">
                      <span className="sr-only">{translateCopy("packagegovernance.actions")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {releases.items.map((release) => (
                    <tr key={release.releaseId}>
                      <td data-cell="primary">
                        <span className="c-admin-version">v{release.version}</span>
                        {release.version === pkg.latestVersion ? (
                          <span className="c-admin-version__latest">
                            {translateCopy("releasegovernance.latest")}
                          </span>
                        ) : null}
                      </td>
                      <td>{formatAdministrationDateTime(release.publishedAt, locale)}</td>
                      <td>{status(release)}</td>
                      <td>
                        {formatAdministrationDateTime(release.availabilityUpdatedAt, locale)}
                        {release.withdrawnBy === null ? null : (
                          <span className="c-admin-version__by">
                            {translateCopy("releasegovernance.withdrawnBy", {
                              name: release.withdrawnBy.displayName,
                            })}
                          </span>
                        )}
                      </td>
                      <td data-cell="actions">
                        <div className="c-admin-table__actions">
                          {action(release)}
                          <AdministrationRowMenu
                            disabled={actionsDisabled}
                            label={translateCopy("releasegovernance.moreForVersion", {
                              version: release.version,
                            })}
                          >
                            <AdministrationRowMenuCopy
                              label={translateCopy("releasegovernance.copyVersionId")}
                              operation="copy-administration-release-id"
                              value={release.releaseId}
                            />
                          </AdministrationRowMenu>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          />
        )}
        {pager}
      </section>
    </div>
  );
}
