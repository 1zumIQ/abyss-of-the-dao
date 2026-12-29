'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './publisher-messages';
import { messages as sharedMessages } from './shared-messages';
import { Badge } from '@daoyuan/ui/badge';
import { availabilityBadgeVariant } from '@daoyuan/workshop-client/static-ui';
import { Ban, CircleCheckBig, Minus, Plus, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';

import {
  packageReleaseGovernanceRoute,
  publisherAdministrationDetailRoute,
  publisherAdministrationListRoute,
} from '@daoyuan/workshop-administration/routes';
import {
  WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
  type WorkshopPublisherDetailReadModelV1,
  type WorkshopPublisherPunishmentHistoryReadModelV1,
  type WorkshopPublisherReferenceV1,
  type WorkshopPublisherRoleHistoryReadModelV1,
  type WorkshopPublisherWorksReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';

import { PublisherAccountMenu, useCanManagePublisherAccounts } from './actions/publisher-security-actions';
import {
  AdministrationAccountName,
  AdministrationEntityHead,
  AdministrationFactBar,
  AdministrationIdChip,
} from './administration-detail';
import {
  AdministrationIdentity,
  AdministrationList,
  AdministrationStackRow,
} from './administration-list';
import {
  formatAdministrationDate,
  formatAdministrationDateTime,
  roleLabel,
  rolesByRank,
  statusBadgeVariant,
  statusLabel,
} from './format';
import { WorkMenu } from './package-governance';

type PublisherWork = WorkshopPublisherWorksReadModelV1['items'][number];
type RoleHistoryItem = WorkshopPublisherRoleHistoryReadModelV1['items'][number];

/**
 * One publisher: the account's head with its Manage account menu, its facts, its published works
 * with their menus, and its role and ban histories side by side.
 */
export function PublisherDetail({
  actionsDisabled = false,
  publisher,
  punishments,
  roleHistory,
  works,
  pagers,
  onReadModelChanged,
  onWorksChanged,
}: Readonly<{
  actionsDisabled?: boolean;
  publisher: WorkshopPublisherDetailReadModelV1;
  punishments: WorkshopPublisherPunishmentHistoryReadModelV1;
  roleHistory: WorkshopPublisherRoleHistoryReadModelV1;
  works: WorkshopPublisherWorksReadModelV1;
  onReadModelChanged?: () => void | Promise<unknown>;
  onWorksChanged?: () => void | Promise<unknown>;
  pagers: Readonly<{
    punishments: ReactNode;
    roles: ReactNode;
    works: ReactNode;
  }>;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const sharedCopy = useTranslations(sharedMessages);
  // A viewer who cannot change accounts gets no Manage account menu.
  const canManageAccount = useCanManagePublisherAccounts();

  return (
    <div className="c-admin-detail">
      <AdministrationEntityHead
        actions={canManageAccount ? (
          <PublisherAccountMenu
            disabled={actionsDisabled}
            onReadModelChanged={onReadModelChanged}
            publisher={publisher}
          />
        ) : undefined}
        by={`@${publisher.username}`}
        crumbs={[{
          href: publisherAdministrationListRoute(),
          label: sharedCopy("managementNavigationDestinations.publishers"),
        }]}
        identifier={(
          <AdministrationIdChip
            copyLabel={translateCopy("moderationtarget.copyPublisherId")}
            label={translateCopy("moderationtarget.publisherId")}
            operation="copy-administration-publisher-id"
            value={publisher.publisherId}
          />
        )}
        shape="round"
        tags={(
          <>
            <Badge variant={statusBadgeVariant(publisher.status)}>
              {statusLabel(publisher.status, locale)}
            </Badge>
            {rolesByRank(publisher.roles).map((publisherRole) => (
              <Badge key={publisherRole} variant="outline">{roleLabel(publisherRole, locale)}</Badge>
            ))}
          </>
        )}
        title={publisher.displayName}
        toneKey={publisher.publisherId}
      />

      <AdministrationFactBar
        facts={[
          { label: sharedCopy("packagegovernance.works"), value: publisher.packageCount },
          { label: translateCopy("publisherdetail.publishedWorks"), value: publisher.publishedPackageCount },
          { label: sharedCopy("releasegovernance.publishedVersions"), value: publisher.releaseCount },
          { label: translateCopy("created"), value: formatAdministrationDate(publisher.createdAt, locale) },
          {
            label: translateCopy("publisherdetail.lastActive"),
            value: formatAdministrationDateTime(publisher.lastSeenAt, locale),
          },
        ]}
      />

      <section aria-labelledby="publisher-works-title" className="c-admin-section">
        <div className="c-admin-section-head">
          <h2 id="publisher-works-title">{sharedCopy("packagegovernance.works")}</h2>
          <p>{translateCopy("publisherdetail.worksLead")}</p>
        </div>
        {works.items.length === 0 ? (
          <p className="c-empty-note">{translateCopy("publisherdetail.noPublishedWorks")}</p>
        ) : (
          <PublisherWorks
            actionsDisabled={actionsDisabled}
            onReadModelChanged={onWorksChanged}
            publisher={publisher}
            works={works.items}
          />
        )}
        {pagers.works}
      </section>

      <div className="c-admin-histories">
        <section aria-labelledby="publisher-role-history-title" className="c-panel">
          <div className="c-panel__head">
            <h2 className="c-panel__title" id="publisher-role-history-title">{translateCopy("publisherdetail.roleHistory")}</h2>
            <span className="c-panel__meta">{translateCopy("publisherdetail.newestFirst")}</span>
          </div>
          {roleHistory.items.length === 0 ? (
            <div className="c-panel__body">
              <p className="c-empty-note">{translateCopy("noRoleRecords")}</p>
            </div>
          ) : (
            <ol className="c-admin-timeline">
              {roleHistory.items.map((item) => (
                <HistoryEntry
                  key={item.eventId}
                  by={<HistoryOperator actor={item.actor} fallback={roleOperatorFallback(item)} />}
                  icon={item.action === 'revoked' ? <Minus /> : <Plus />}
                  occurredAt={item.occurredAt}
                  reason={item.reason}
                  tone={item.action === 'revoked' ? undefined : 'gold'}
                  what={item.action === 'bootstrap'
                    ? translateCopy("publisherdetail.initialGrantOf", { value1: roleLabel(item.role, locale) })
                    : translateCopy(
                        item.action === 'granted' ? "publisherdetail.granted" : "publisherdetail.revoked",
                        { role: roleLabel(item.role, locale) },
                      )}
                />
              ))}
            </ol>
          )}
          {pagers.roles ? <div className="c-panel__body">{pagers.roles}</div> : null}
        </section>

        <section aria-labelledby="publisher-punishment-title" className="c-panel">
          <div className="c-panel__head">
            <h2 className="c-panel__title" id="publisher-punishment-title">{translateCopy("publisherdetail.banHistory")}</h2>
            <span className="c-panel__meta">{translateCopy("publisherdetail.newestFirst")}</span>
          </div>
          {punishments.items.length === 0 ? (
            <div className="c-panel__body">
              <p className="c-admin-clear c-admin-clear--bare">
                <CircleCheckBig aria-hidden="true" />
                {translateCopy("noPenaltyRecords")}
              </p>
            </div>
          ) : (
            <ol className="c-admin-timeline">
              {punishments.items.map((item) => (
                <HistoryEntry
                  key={item.eventId}
                  by={<HistoryOperator actor={item.actor} fallback="system" />}
                  icon={item.nextStatus === 'banned' ? <Ban /> : <ShieldCheck />}
                  occurredAt={item.occurredAt}
                  reason={item.reason}
                  tone={item.nextStatus === 'banned' ? 'danger' : undefined}
                  what={item.nextStatus === 'banned'
                    ? translateCopy("publisherdetail.banned")
                    : translateCopy("publisherdetail.unbanned")}
                />
              ))}
            </ol>
          )}
          {pagers.punishments ? <div className="c-panel__body">{pagers.punishments}</div> : null}
        </section>
      </div>
    </div>
  );
}

/** The publisher's works: a table on wider screens, stacked rows on phones; each opens its versions. */
function PublisherWorks({
  actionsDisabled,
  onReadModelChanged,
  publisher,
  works,
}: Readonly<{
  actionsDisabled: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  publisher: WorkshopPublisherDetailReadModelV1;
  works: readonly PublisherWork[];
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const sharedCopy = useTranslations(sharedMessages);
  const type = (work: PublisherWork) => (work.packageType === 'dlc'
    ? sharedCopy("packagegovernance.dlc")
    : sharedCopy("packagegovernance.mod"));
  const status = (work: PublisherWork) => (
    <Badge variant={availabilityBadgeVariant(work.availability)}>
      {work.availability === 'available' ? sharedCopy("available") : sharedCopy("unlisted")}
    </Badge>
  );
  return (
    <AdministrationList
      label={sharedCopy("packagegovernance.works")}
      rows={works.map((work) => (
        <AdministrationStackRow
          key={work.packageRecordId}
          context={sharedCopy("packagegovernance.contextWithVersion", {
            context: type(work),
            version: work.latestVersion,
          })}
          end={status(work)}
          href={packageReleaseGovernanceRoute(work.packageRecordId)}
          title={work.title}
          toneKey={work.packageId}
        />
      ))}
      table={(
        <table>
          <thead>
            <tr>
              <th scope="col">{sharedCopy("packagegovernance.work")}</th>
              <th scope="col">{sharedCopy("packagegovernance.latest")}</th>
              <th data-align="end" scope="col">{sharedCopy("packagegovernance.versions")}</th>
              <th scope="col">{translateCopy("publisherdetail.lastPublished")}</th>
              <th scope="col">{sharedCopy("packagegovernance.status")}</th>
              <th data-cell="actions" scope="col">
                <span className="sr-only">{sharedCopy("packagegovernance.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {works.map((work) => (
              <tr key={work.packageRecordId}>
                <td data-cell="primary">
                  <AdministrationIdentity
                    context={type(work)}
                    href={packageReleaseGovernanceRoute(work.packageRecordId)}
                    title={work.title}
                    toneKey={work.packageId}
                  />
                </td>
                <td>v{work.latestVersion}</td>
                <td data-align="end">{work.releaseCount}</td>
                <td>{formatAdministrationDateTime(work.lastPublishedAt, locale)}</td>
                <td>{status(work)}</td>
                <td data-cell="actions">
                  <div className="c-admin-table__actions">
                    <WorkMenu
                      actionsDisabled={actionsDisabled}
                      item={{ ...work, publisherDisplayName: publisher.displayName }}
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
  );
}

/** One history event: what changed and when, the reason, and who did it. */
function HistoryEntry({
  by,
  icon,
  occurredAt,
  reason,
  tone,
  what,
}: Readonly<{
  by: ReactNode;
  icon: ReactNode;
  occurredAt: string;
  reason: string | null;
  tone?: 'danger' | 'gold';
  what: string;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  return (
    <li className="c-admin-timeline__item">
      <span aria-hidden="true" className="c-admin-timeline__icon" data-tone={tone}>{icon}</span>
      <p className="c-admin-timeline__what">{what}</p>
      <time dateTime={occurredAt}>{formatAdministrationDateTime(occurredAt, locale)}</time>
      <p className="c-admin-timeline__reason">
        {reason ?? translateCopy("publisherdetail.noReasonSavedInHistoricalRecord")}
      </p>
      <p className="c-admin-timeline__by">{by}</p>
    </li>
  );
}

/** Who acted when no account did: the CLI, the system bootstrap, or the system or a removed account. */
type OperatorFallback = 'bootstrap' | 'cli' | 'system';

function roleOperatorFallback(item: RoleHistoryItem): OperatorFallback {
  if (item.action === 'bootstrap') return 'bootstrap';
  return item.reason === WORKSHOP_OPERATOR_ROLE_GRANT_REASON ? 'cli' : 'system';
}

/** The operator by name and @username, linking to their account, or what acted in their place. */
function HistoryOperator({
  actor,
  fallback,
}: Readonly<{ actor: WorkshopPublisherReferenceV1 | null; fallback: OperatorFallback }>) {
  const translateCopy = useTranslations(messages);
  if (actor === null) {
    return translateCopy("publisherdetail.byOperator", {
      name: translateCopy(fallback === 'bootstrap'
        ? "publisherdetail.systemBootstrap"
        : fallback === 'cli'
          ? "publisherdetail.cliOperations"
          : "publisherdetail.systemOrRemovedIdentity"),
    });
  }
  return (
    <>
      {translateCopy("publisherdetail.byPrefix")}{' '}
      <AdministrationAccountName
        displayName={actor.displayName}
        href={publisherAdministrationDetailRoute(actor.publisherId)}
        username={actor.username}
      />
    </>
  );
}
