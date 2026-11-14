'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { Badge } from '@daoyuan/ui/badge';
import { packageTypeBadgeVariant, availabilityBadgeVariant } from '@daoyuan/workshop-client/static-ui';
import { Button } from '@daoyuan/ui/button';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import {
  NativeSelect,
  NativeSelectOption,
} from '@daoyuan/ui/native-select';
import type { ReactNode } from 'react';
import { WORKSHOP_PACKAGE_TYPES } from '@daoyuan/content/workshop-identity';

import type {
  WorkshopPackageGovernanceDeletionFilter,
  WorkshopPackageGovernanceReadModelV1,
  WorkshopPackageGovernanceTypeFilter,
} from '@daoyuan/workshop-governance/moderation/domain';
import { FilterForm } from '@daoyuan/workshop-client/shell/FilterForm';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';

import { PackageModerationAction } from './actions/package-moderation-action';
import { formatAdministrationDateTime } from './format';
import {
  packageGovernanceRoute,
  packageReleaseGovernanceRoute,
  wikiPackageAdministrationRoute,
} from '@daoyuan/workshop-governance/administration/routes';



export function PackageGovernance({
  actionsDisabled = false,
  deletion,
  onReadModelChanged,
  packageType,
  packages,
  pager,
}: Readonly<{
  actionsDisabled?: boolean;
  deletion: WorkshopPackageGovernanceDeletionFilter;
  onReadModelChanged?: () => void | Promise<unknown>;
  packageType: WorkshopPackageGovernanceTypeFilter;
  packages: WorkshopPackageGovernanceReadModelV1;
  pager?: ReactNode;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const packageTypeLabels = Object.freeze({
  dlc: translateCopy("officialDlc"),
  mod: translateCopy("communityMod"),
});
  return (
    <section aria-label={translateCopy("packagegovernance.publishedPackages")} className="l-stack">
      <Button asChild variant="outline">
        <NavigationLink href="/workshop/dashboard">
          {translateCopy("packagegovernance.openAuthoringDashboard")}
        </NavigationLink>
      </Button>
      <FilterForm
        action={packageGovernanceRoute()}
        className="c-toolbar c-admin-filters"
        hrefFor={(field) => packageGovernanceRoute({
          packageType: field('packageType', ['all', ...WORKSHOP_PACKAGE_TYPES]),
          deletion: field('deletion', ['all', 'active', 'deleted']),
        })}
      >
        <Field>
          <FieldLabel htmlFor="admin-package-type">{translateCopy("contentType")}</FieldLabel>
          <NativeSelect defaultValue={packageType} id="admin-package-type" name="packageType">
            <NativeSelectOption value="all">{translateCopy("allTypes")}</NativeSelectOption>
            {WORKSHOP_PACKAGE_TYPES.map((type) => (
              <NativeSelectOption key={type} value={type}>{packageTypeLabels[type]}</NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor="admin-package-deletion">{translateCopy("listingStatus")}</FieldLabel>
          <NativeSelect defaultValue={deletion} id="admin-package-deletion" name="deletion">
            <NativeSelectOption value="all">{translateCopy("allStatuses")}</NativeSelectOption>
            <NativeSelectOption value="active">{translateCopy("available")}</NativeSelectOption>
            <NativeSelectOption value="deleted">{translateCopy("unlisted")}</NativeSelectOption>
          </NativeSelect>
        </Field>
        <Button type="submit" variant="outline">{translateCopy("filter")}</Button>
      </FilterForm>

      {packages.items.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__title">{translateCopy("noMatchingContent")}</p>
          <p className="c-empty__description">
            {translateCopy("noPublishedContentMatchesTheseFiltersChangeTheContent")}</p>
        </div>
      ) : (
        <div className="c-rowlist">
          {packages.items.map((item) => (
            <div className="c-rowlist__row" key={item.packageRecordId}>
              <div className="c-rowlist__main">
                <div className="c-rowlist__title">
                  <h3 className="c-rowlist__name c-mono" title={item.packageId}>{item.packageId}</h3>
                  <Badge variant={packageTypeBadgeVariant(item.packageType)}>
                    {packageTypeLabels[item.packageType]}
                  </Badge>
                  <Badge variant={availabilityBadgeVariant(item.availability)}>
                    {item.availability === 'available' ? translateCopy("available") : translateCopy("unlisted")}
                  </Badge>
                </div>
                <p className="c-rowlist__id">
                  {item.ownerPublisherId === null
                    ? translateCopy("packagegovernance.officialPlatformContent")
                    : translateCopy("cleanuprow.publisher", { value1: String(item.ownerPublisherId) })}
                </p>
                <dl className="c-admin-facts">
                  <div className="c-admin-facts__item">
                    <dt>{translateCopy("latestVersion")}</dt>
                    <dd>v{item.latestRelease.version}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>{translateCopy("publicationTime")}</dt>
                    <dd>{formatAdministrationDateTime(item.latestRelease.publishedAt, locale)}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>{translateCopy("versionCount")}</dt>
                    <dd>{item.releaseCount}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>{translateCopy("firstPublication")}</dt>
                    <dd>{formatAdministrationDateTime(item.firstPublishedAt, locale)}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>{translateCopy("statusUpdated")}</dt>
                    <dd>{formatAdministrationDateTime(item.availabilityUpdatedAt, locale)}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>{translateCopy("unlistedAt")}</dt>
                    <dd>
                      {item.availability === 'withdrawn'
                        ? formatAdministrationDateTime(item.availabilityUpdatedAt, locale)
                        : '—'}
                    </dd>
                  </div>
                </dl>
              </div>
              <div className="c-rowlist__actions">
                <Button asChild variant="outline">
                  <NavigationLink href={packageReleaseGovernanceRoute(item.packageRecordId)}>
                    {translateCopy("manageVersions")}</NavigationLink>
                </Button>
                <Button asChild variant="outline">
                  <NavigationLink href={wikiPackageAdministrationRoute(item.packageId)}>
                    {translateCopy("packagegovernance.wikiEntries")}</NavigationLink>
                </Button>
                <PackageModerationAction
                  disabled={actionsDisabled}
                  availability={item.availability}
                  availabilityRevision={item.availabilityRevision}
                  availabilityUpdatedAt={item.availabilityUpdatedAt}
                  onReadModelChanged={onReadModelChanged}
                  packageId={item.packageId}
                  packageRecordId={item.packageRecordId}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {pager}
    </section>
  );
}
