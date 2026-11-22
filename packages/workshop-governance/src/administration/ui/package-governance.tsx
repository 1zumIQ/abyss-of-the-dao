'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './work-messages';
import { messages as sharedMessages } from './shared-messages';
import { Badge } from '@daoyuan/ui/badge';
import type { MobileShellSearchRegistration } from '@daoyuan/ui/mobile-shell';
import { availabilityBadgeVariant } from '@daoyuan/workshop-client/static-ui';
import { BookOpen, ExternalLink, EyeOff, Layers, RotateCcw } from 'lucide-react';
import type { Route } from 'next';
import type { ReactNode } from 'react';
import { workshopPackagePagePath } from '@daoyuan/content/workshop-identity';

import type {
  ListWorkshopPackageGovernanceQueryV1,
  WorkshopPackageGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';

import { PackageModerationAction } from './actions/package-moderation-action';
import {
  AdministrationEmptyResults,
  AdministrationFilter,
  AdministrationIdentity,
  AdministrationList,
  AdministrationResultCount,
  AdministrationRowMenu,
  AdministrationRowMenuAction,
  AdministrationRowMenuCopy,
  AdministrationRowMenuLink,
  AdministrationRowMenuSeparator,
  AdministrationSearchField,
  AdministrationStackRow,
  AdministrationToolbar,
} from './administration-list';
import { formatAdministrationDate } from './format';
import {
  packageGovernanceRoute,
  packageReleaseGovernanceRoute,
  wikiPackageAdministrationRoute,
} from '@daoyuan/workshop-governance/administration/routes';

type WorkshopPackageGovernanceItemV1 = WorkshopPackageGovernanceReadModelV1['items'][number];

/** Works list: search, type and status filters, then one row per published work with its menu. */
export function PackageGovernance({
  actionsDisabled = false,
  onReadModelChanged,
  packages,
  pager,
  query,
  search,
}: Readonly<{
  actionsDisabled?: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  packages: WorkshopPackageGovernanceReadModelV1;
  pager?: ReactNode;
  /** The list query the URL holds; filters keep its search and return to the first page. */
  query: Pick<ListWorkshopPackageGovernanceQueryV1, 'deletion' | 'packageType' | 'search'>;
  search: MobileShellSearchRegistration;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const sharedCopy = useTranslations(sharedMessages);
  const context = (item: WorkshopPackageGovernanceItemV1) => (
    item.publisherDisplayName === null
      ? translateCopy("packagegovernance.officialDlc")
      : translateCopy("packagegovernance.byPublisher", { publisher: item.publisherDisplayName })
  );
  const status = (item: WorkshopPackageGovernanceItemV1) => (
    <Badge variant={availabilityBadgeVariant(item.availability)}>
      {item.availability === 'available' ? sharedCopy("available") : sharedCopy("unlisted")}
    </Badge>
  );

  return (
    <section aria-label={sharedCopy("packagegovernance.works")} className="l-stack">
      <AdministrationToolbar>
        <AdministrationSearchField search={search} />
        <AdministrationFilter
          label={translateCopy("packagegovernance.type")}
          options={([
            ['all', translateCopy("packagegovernance.all")],
            ['dlc', sharedCopy("packagegovernance.dlc")],
            ['mod', sharedCopy("packagegovernance.mod")],
          ] as const).map(([value, label]) => ({
            value,
            label,
            href: packageGovernanceRoute({ deletion: query.deletion, packageType: value, search: query.search }),
          }))}
          value={query.packageType}
        />
        <AdministrationFilter
          label={sharedCopy("packagegovernance.status")}
          options={([
            ['all', translateCopy("packagegovernance.all")],
            ['active', sharedCopy("available")],
            ['deleted', sharedCopy("unlisted")],
          ] as const).map(([value, label]) => ({
            value,
            label,
            ...(value === 'all' ? { phoneLabel: translateCopy("packagegovernance.anyStatus") } : {}),
            href: packageGovernanceRoute({ deletion: value, packageType: query.packageType, search: query.search }),
          }))}
          value={query.deletion}
        />
        <AdministrationResultCount count={packages.items.length} />
      </AdministrationToolbar>

      {packages.items.length === 0 ? (
        <AdministrationEmptyResults
          clearHref={query.search !== '' || query.packageType !== 'all' || query.deletion !== 'all'
            ? packageGovernanceRoute()
            : null}
          description={query.search === ''
            ? translateCopy("packagegovernance.changeTheSearchTypeOrStatus")
            : translateCopy("packagegovernance.nothingMatchesAmong", {
              search: query.search,
              scope: translateCopy(`packagegovernance.scope.${query.deletion}.${query.packageType}`),
            })}
          title={translateCopy("packagegovernance.noMatchingWorks")}
        />
      ) : (
        <AdministrationList
          label={sharedCopy("packagegovernance.works")}
          rows={packages.items.map((item) => (
            <AdministrationStackRow
              key={item.packageRecordId}
              context={sharedCopy("packagegovernance.contextWithVersion", {
                context: context(item),
                version: item.latestVersion,
              })}
              end={status(item)}
              href={packageReleaseGovernanceRoute(item.packageRecordId)}
              title={item.title}
              toneKey={item.packageId}
            />
          ))}
          table={(
            <table>
              <thead>
                <tr>
                  <th scope="col">{sharedCopy("packagegovernance.work")}</th>
                  <th scope="col">{sharedCopy("packagegovernance.latest")}</th>
                  <th data-align="end" scope="col">{sharedCopy("packagegovernance.versions")}</th>
                  <th aria-sort="descending" scope="col">
                    {translateCopy("packagegovernance.firstPublished")}<span aria-hidden="true"> ↓</span>
                  </th>
                  <th scope="col">{sharedCopy("packagegovernance.status")}</th>
                  <th data-cell="actions" scope="col">
                    <span className="sr-only">{sharedCopy("packagegovernance.actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {packages.items.map((item) => (
                  <tr key={item.packageRecordId}>
                    <td data-cell="primary">
                      <AdministrationIdentity
                        context={context(item)}
                        href={packageReleaseGovernanceRoute(item.packageRecordId)}
                        title={item.title}
                        toneKey={item.packageId}
                      />
                    </td>
                    <td>v{item.latestVersion}</td>
                    <td data-align="end">{item.releaseCount}</td>
                    <td>{formatAdministrationDate(item.firstPublishedAt, locale)}</td>
                    <td>{status(item)}</td>
                    <td data-cell="actions">
                      <div className="c-admin-table__actions">
                        <WorkMenu
                          actionsDisabled={actionsDisabled}
                          item={item}
                          onReadModelChanged={onReadModelChanged}
                        />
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
  );
}

/** What a work's menu needs: the facts a Works row shows and the availability token it moderates by. */
type WorkMenuItem = Pick<
  WorkshopPackageGovernanceItemV1,
  | 'availability'
  | 'availabilityRevision'
  | 'availabilityUpdatedAt'
  | 'latestVersion'
  | 'packageId'
  | 'packageRecordId'
  | 'packageType'
  | 'publisherDisplayName'
  | 'releaseCount'
  | 'title'
>;

/** A work's ⋯ menu: its pages, its ID, and unlisting or restoring it through the reason dialog. */
export function WorkMenu({
  actionsDisabled,
  item,
  onReadModelChanged,
}: Readonly<{
  actionsDisabled: boolean;
  item: WorkMenuItem;
  onReadModelChanged?: () => void | Promise<unknown>;
}>) {
  const translateCopy = useTranslations(messages);
  const sharedCopy = useTranslations(sharedMessages);
  return (
    <PackageModerationAction
      availability={item.availability}
      availabilityRevision={item.availabilityRevision}
      availabilityUpdatedAt={item.availabilityUpdatedAt}
      disabled={actionsDisabled}
      onReadModelChanged={onReadModelChanged}
      packageId={item.packageId}
      packageRecordId={item.packageRecordId}
      work={{
        title: item.title,
        publisherName: item.publisherDisplayName,
        packageType: item.packageType,
        latestVersion: item.latestVersion,
        releaseCount: item.releaseCount,
      }}
    >
      {(moderation) => (
        <AdministrationRowMenu
          disabled={actionsDisabled}
          label={translateCopy("packagegovernance.moreFor", { title: item.title })}
        >
          <AdministrationRowMenuLink
            href={packageReleaseGovernanceRoute(item.packageRecordId)}
            icon={<Layers aria-hidden="true" />}
          >
            {sharedCopy("packagegovernance.versions")}
          </AdministrationRowMenuLink>
          <AdministrationRowMenuLink
            href={wikiPackageAdministrationRoute(item.packageRecordId)}
            icon={<BookOpen aria-hidden="true" />}
          >
            {translateCopy("packagegovernance.wikiEntries")}
          </AdministrationRowMenuLink>
          {item.availability === 'available' ? (
            <AdministrationRowMenuLink
              href={workshopPackagePagePath(item.packageId) as Route}
              icon={<ExternalLink aria-hidden="true" />}
            >
              {translateCopy("packagegovernance.openInPublicDirectory")}
            </AdministrationRowMenuLink>
          ) : null}
          <AdministrationRowMenuCopy
            label={translateCopy("packagegovernance.copyPackageId")}
            operation="copy-administration-package-id"
            value={item.packageId}
          />
          <AdministrationRowMenuSeparator />
          <AdministrationRowMenuAction
            disabled={moderation.disabled}
            icon={moderation.action === 'soft-delete'
              ? <EyeOff aria-hidden="true" />
              : <RotateCcw aria-hidden="true" />}
            onSelect={moderation.open}
            tone={moderation.action === 'soft-delete' ? 'danger' : undefined}
          >
            {moderation.action === 'soft-delete'
              ? translateCopy("packagegovernance.unlist")
              : translateCopy("packagegovernance.restore")}
          </AdministrationRowMenuAction>
        </AdministrationRowMenu>
      )}
    </PackageModerationAction>
  );
}
