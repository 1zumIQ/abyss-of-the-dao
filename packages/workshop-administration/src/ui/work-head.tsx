'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import {
  MobileShellStatus,
  type MobileShellMenuRegistration,
} from '@daoyuan/ui/mobile-shell';
import * as Effect from 'effect/Effect';
import { Copy, ExternalLink, EyeOff, RotateCcw } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

import { workshopPackagePagePath } from '@daoyuan/content/workshop-identity';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { runPromise } from '@daoyuan/effect-kit/run';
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
} from '@daoyuan/workshop-administration/routes';

import { PackageModerationAction } from './actions/package-moderation-action';
import {
  AdministrationAccountName,
  AdministrationDetailTabs,
  AdministrationEntityHead,
  AdministrationFactBar,
  AdministrationIdChip,
} from './administration-detail';
import { ManagementEntityChrome } from './administration-navigation';
import { formatAdministrationDate, formatAdministrationDateTime } from './format';
import { messages } from './work-messages';
import { messages as sharedMessages } from './shared-messages';

export type WorkHeadPackage = WorkshopPackageReleaseGovernanceReadModelV1['package'];

/** How long the phone top bar confirms a copied package ID. */
const COPIED_STATUS_MILLISECONDS = 1600;

/**
 * The top of both tabs of a work: its head with its own unlisting, its facts, who unlisted it,
 * and the Versions and Wiki entries tabs with their counts. On phones the top bar leads back to
 * Works and its ⋯ menu carries the head's actions.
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
  const sharedCopy = useTranslations(sharedMessages);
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
          { label: sharedCopy("releasegovernance.publishedVersions"), value: pkg.releaseCount },
          {
            label: translateCopy("packagegovernance.firstPublished"),
            value: formatAdministrationDate(pkg.firstPublishedAt, locale),
          },
          {
            label: translateCopy("statusUpdated2"),
            value: <>
              <span className="c-admin-wide-only">{formatAdministrationDateTime(pkg.availabilityUpdatedAt, locale)}</span>
              <span className="c-admin-phone-only">{formatAdministrationDate(pkg.availabilityUpdatedAt, locale)}</span>
            </>,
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
            label: sharedCopy("packagegovernance.versions"),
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
  const sharedCopy = useTranslations(sharedMessages);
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
                <Button asChild className="c-admin-entity__action" variant="outline">
                  <NavigationLink href={workshopPackagePagePath(pkg.packageId) as Route}>
                    {translateCopy("packagegovernance.openInPublicDirectory")}
                    <ExternalLink aria-hidden="true" />
                  </NavigationLink>
                </Button>
              ) : null}
              <Button
                aria-label={`${moderation.label} ${pkg.title}`}
                className="c-admin-entity__action"
                disabled={moderation.disabled}
                onClick={moderation.open}
                type="button"
                variant={moderation.action === 'soft-delete' ? 'destructive' : 'outline'}
              >
                {moderation.action === 'soft-delete'
                  ? translateCopy("packagegovernance.unlist")
                  : translateCopy("packagegovernance.restore")}
              </Button>
              <WorkPhoneChrome
                moderation={moderation}
                pkg={pkg}
              />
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
      crumbs={[{ href: packageGovernanceRoute(), label: sharedCopy("packagegovernance.works") }]}
      identifier={(
        <AdministrationIdChip
          copyLabel={translateCopy("packagegovernance.copyPackageId")}
          label={translateCopy("releasegovernance.packageId")}
          operation="copy-administration-package-id"
          value={pkg.packageId}
        />
      )}
      phoneMenu
      tags={(
        <>
          <Badge variant={packageTypeBadgeVariant(pkg.packageType)}>
            {pkg.packageType === 'dlc' ? translateCopy("officialDlc") : translateCopy("communityMod")}
          </Badge>
          <Badge variant={availabilityBadgeVariant(pkg.availability)}>
            {pkg.availability === 'available' ? sharedCopy("available") : sharedCopy("unlisted")}
          </Badge>
        </>
      )}
      title={pkg.title}
      toneKey={pkg.packageId}
    />
  );
}

/**
 * The phone top bar of a work: Back to Works in the lead, and a ⋯ menu holding the head's actions,
 * Unlist or Restore last. A copied package ID is confirmed under the title.
 */
function WorkPhoneChrome({
  moderation,
  pkg,
}: Readonly<{
  moderation: Readonly<{
    action: 'soft-delete' | 'restore';
    disabled: boolean;
    open: () => void;
  }>;
  pkg: WorkHeadPackage;
}>) {
  const translateCopy = useTranslations(messages);
  const sharedCopy = useTranslations(sharedMessages);
  const router = useRouter();
  const [copied, setCopied] = useState<boolean | null>(null);
  // The menu is registered once per state; the dialog opener changes every render.
  const openModeration = useRef(moderation.open);
  useEffect(() => {
    openModeration.current = moderation.open;
  });
  useScopedEffect(() => (copied === true
    ? Effect.sleep(COPIED_STATUS_MILLISECONDS).pipe(Effect.andThen(Effect.sync(() => { setCopied(null); })))
    : Effect.void), [copied]);

  const { packageId, title } = pkg;
  const available = pkg.availability === 'available';
  const unlisting = moderation.action === 'soft-delete';
  const disabled = moderation.disabled;
  const menu = useMemo<MobileShellMenuRegistration>(() => ({
    label: translateCopy("packagegovernance.moreFor", { title }),
    // The ⋯ button is named by the menu: "More for 青云宗扩展".
    triggerLabel: () => translateCopy("packagegovernance.moreFor", { title }),
    variant: 'administration',
    items: [
      ...(available ? [{
        kind: 'action' as const,
        key: 'open-in-public-directory',
        label: translateCopy("packagegovernance.openInPublicDirectory"),
        icon: ExternalLink,
        onSelect: () => router.push(workshopPackagePagePath(packageId) as Route),
      }] : []),
      {
        kind: 'action',
        key: 'copy-package-id',
        label: translateCopy("packagegovernance.copyPackageId"),
        icon: Copy,
        onSelect: () => {
          void runPromise(Effect.map(
            awaitPort(writeClipboardText(packageId, { operation: 'copy-administration-package-id' })),
            (result) => setCopied(result.ok),
          ));
        },
      },
      { kind: 'separator', key: 'moderation-separator' },
      {
        kind: 'action',
        key: 'moderation',
        label: unlisting
          ? translateCopy("packagegovernance.unlist")
          : translateCopy("packagegovernance.restore"),
        ariaLabel: `${unlisting
          ? translateCopy("packagegovernance.unlist")
          : translateCopy("packagegovernance.restore")} ${title}`,
        icon: unlisting ? EyeOff : RotateCcw,
        // Unlisting takes the danger tone, as the board draws it; restoring reads as an ordinary item.
        tone: unlisting ? 'danger' : undefined,
        disabled,
        onSelect: () => openModeration.current(),
      },
    ],
  }), [available, disabled, packageId, router, title, translateCopy, unlisting]);

  return (
    <>
      <ManagementEntityChrome
        back={{ href: packageGovernanceRoute(), label: translateCopy("workhead.backToWorks") }}
        menu={menu}
      />
      {copied === null ? null : (
        <MobileShellStatus
          label={copied ? sharedCopy("administrationlist.copied") : packageId}
          tone={copied ? 'accent' : 'warning'}
        />
      )}
    </>
  );
}
