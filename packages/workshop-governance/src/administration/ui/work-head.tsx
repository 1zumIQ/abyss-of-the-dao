'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { ExternalLink } from 'lucide-react';
import type { Route } from 'next';

import { workshopPackagePagePath } from '@daoyuan/content/workshop-identity';
import { availabilityBadgeVariant, packageTypeBadgeVariant } from '@daoyuan/workshop-client/static-ui';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import type {
  WorkshopPackageReleaseGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import {
  packageGovernanceRoute,
  packageReleaseGovernanceRoute,
  publisherAdministrationDetailRoute,
  wikiPackageAdministrationRoute,
} from '@daoyuan/workshop-governance/administration/routes';

import { PackageModerationAction } from './actions/package-moderation-action';
import {
  AdministrationAccountName,
  AdministrationDetailTabs,
  AdministrationEntityHead,
  AdministrationFactBar,
  AdministrationIdChip,
} from './administration-detail';
import { formatAdministrationDate, formatAdministrationDateTime } from './format';
import { messages } from './messages';

export type WorkHeadPackage = WorkshopPackageReleaseGovernanceReadModelV1['package'];

/**
 * The top of both tabs of a work: its head with its own unlisting, its facts, who unlisted it,
 * and the Versions and Wiki entries tabs with their counts.
 */
export function WorkFrame({
  actionsDisabled,
  current,
  onReadModelChanged,
  pkg,
}: Readonly<{
  actionsDisabled: boolean;
  current: 'versions' | 'wiki';
  onReadModelChanged?: () => void | Promise<unknown>;
  pkg: WorkHeadPackage;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  return (
    <>
      <WorkHead
        actionsDisabled={actionsDisabled}
        onReadModelChanged={onReadModelChanged}
        pkg={pkg}
      />

      <AdministrationFactBar
        facts={[
          { label: translateCopy("releasegovernance.latestVersion"), value: `v${pkg.latestVersion}` },
          { label: translateCopy("releasegovernance.publishedVersions"), value: pkg.releaseCount },
          {
            label: translateCopy("packagegovernance.firstPublished"),
            value: formatAdministrationDate(pkg.firstPublishedAt, locale),
          },
          {
            label: translateCopy("statusUpdated2"),
            value: formatAdministrationDateTime(pkg.availabilityUpdatedAt, locale),
          },
        ]}
      />

      {pkg.unlistedBy === null ? null : (
        <p className="c-workshop-notice" data-tone="neutral">
          {translateCopy(current === 'wiki' ? "workhead.unlistedByWiki" : "releasegovernance.unlistedBy", {
            name: pkg.unlistedBy.displayName,
            date: formatAdministrationDateTime(pkg.availabilityUpdatedAt, locale),
          })}
        </p>
      )}

      <AdministrationDetailTabs
        label={pkg.title}
        tabs={[
          {
            href: packageReleaseGovernanceRoute(pkg.packageRecordId),
            label: translateCopy("packagegovernance.versions"),
            count: pkg.releaseCount,
            current: current === 'versions',
          },
          {
            href: wikiPackageAdministrationRoute(pkg.packageRecordId),
            label: translateCopy("packagegovernance.wikiEntries"),
            count: pkg.wikiEntryCount,
            current: current === 'wiki',
          },
        ]}
      />
    </>
  );
}

/** The work's head: crumbs back to Works, its title and publisher, state, ID, and its own actions. */
function WorkHead({
  actionsDisabled,
  onReadModelChanged,
  pkg,
}: Readonly<{
  actionsDisabled: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  pkg: WorkHeadPackage;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <AdministrationEntityHead
      actions={(
        <PackageModerationAction
          availability={pkg.availability}
          availabilityRevision={pkg.availabilityRevision}
          availabilityUpdatedAt={pkg.availabilityUpdatedAt}
          disabled={actionsDisabled}
          onReadModelChanged={onReadModelChanged}
          packageId={pkg.packageId}
          packageRecordId={pkg.packageRecordId}
          work={{
            title: pkg.title,
            publisherName: pkg.publisher?.displayName ?? null,
            packageType: pkg.packageType,
            latestVersion: pkg.latestVersion,
            releaseCount: pkg.releaseCount,
          }}
        >
          {(moderation) => (
            <>
              {pkg.availability === 'available' ? (
                <Button asChild size="sm" variant="outline">
                  <NavigationLink href={workshopPackagePagePath(pkg.packageId) as Route}>
                    {translateCopy("packagegovernance.openInPublicDirectory")}
                    <ExternalLink aria-hidden="true" />
                  </NavigationLink>
                </Button>
              ) : null}
              <Button
                aria-label={`${moderation.label} ${pkg.title}`}
                disabled={moderation.disabled}
                onClick={moderation.open}
                size="sm"
                type="button"
                variant={moderation.action === 'soft-delete' ? 'destructive' : 'outline'}
              >
                {moderation.action === 'soft-delete'
                  ? translateCopy("packagegovernance.unlist")
                  : translateCopy("packagegovernance.restore")}
              </Button>
            </>
          )}
        </PackageModerationAction>
      )}
      by={pkg.publisher === null
        ? translateCopy("packagegovernance.officialPlatformContent")
        : (
          <>
            {translateCopy("releasegovernance.by")}{' '}
            <AdministrationAccountName
              displayName={pkg.publisher.displayName}
              href={publisherAdministrationDetailRoute(pkg.publisher.publisherId)}
              username={pkg.publisher.username}
            />
          </>
        )}
      crumbs={[{ href: packageGovernanceRoute(), label: translateCopy("packagegovernance.works") }]}
      tags={(
        <>
          <Badge variant={packageTypeBadgeVariant(pkg.packageType)}>
            {pkg.packageType === 'dlc' ? translateCopy("officialDlc") : translateCopy("communityMod")}
          </Badge>
          <Badge variant={availabilityBadgeVariant(pkg.availability)}>
            {pkg.availability === 'available' ? translateCopy("available") : translateCopy("unlisted")}
          </Badge>
          <AdministrationIdChip
            copyLabel={translateCopy("packagegovernance.copyPackageId")}
            label={translateCopy("releasegovernance.packageId")}
            operation="copy-administration-package-id"
            value={pkg.packageId}
          />
        </>
      )}
      title={pkg.title}
      toneKey={pkg.packageId}
    />
  );
}
