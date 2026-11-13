'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import {
  NativeSelect,
  NativeSelectOption,
} from '@daoyuan/ui/native-select';
import type { ReactNode } from 'react';

import type {
  WorkshopPublisherListReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';
import { FilterForm } from '@daoyuan/workshop-client/shell/FilterForm';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';

import {
  formatAdministrationDateTime,
  roleLabel,
  statusBadgeVariant,
  statusLabel,
} from './format';
import {
  publisherAdministrationDetailRoute,
  publisherAdministrationListRoute,
} from '@daoyuan/workshop-governance/administration/routes';

export function PublisherList({
  publishers,
  status,
  role,
  pager,
}: Readonly<{
  publishers: WorkshopPublisherListReadModelV1;
  status: 'active' | 'all' | 'banned';
  role: 'admin' | 'all' | 'moderator';
  pager?: ReactNode;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  return (
    <section aria-label={translateCopy("publisherlist.publishers")} className="l-stack">
      <FilterForm
        action={publisherAdministrationListRoute()}
        className="c-toolbar c-admin-filters"
        hrefFor={(field) => publisherAdministrationListRoute({
          status: field('status', ['all', 'active', 'banned']),
          role: field('role', ['all', 'moderator', 'admin']),
        })}
      >
        <Field>
          <FieldLabel htmlFor="admin-publisher-status">{translateCopy("accountStatus")}</FieldLabel>
          <NativeSelect defaultValue={status} id="admin-publisher-status" name="status">
            <NativeSelectOption value="all">{translateCopy("allStatuses")}</NativeSelectOption>
            <NativeSelectOption value="active">{translateCopy("active")}</NativeSelectOption>
            <NativeSelectOption value="banned">{translateCopy("banned")}</NativeSelectOption>
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor="admin-publisher-role">{translateCopy("accountPermissions")}</FieldLabel>
          <NativeSelect defaultValue={role} id="admin-publisher-role" name="role">
            <NativeSelectOption value="all">{translateCopy("allRoles")}</NativeSelectOption>
            <NativeSelectOption value="moderator">{translateCopy("reviewer")}</NativeSelectOption>
            <NativeSelectOption value="admin">{translateCopy("administrator")}</NativeSelectOption>
          </NativeSelect>
        </Field>
        <Button type="submit" variant="outline">{translateCopy("filter")}</Button>
      </FilterForm>

      {publishers.items.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__title">{translateCopy("noMatchingPublishers")}</p>
          <p className="c-empty__description">
            {translateCopy("noPublishersMatchTheseFiltersChangeTheAccountStatus")}</p>
        </div>
      ) : (
        <div className="c-rowlist">
          {publishers.items.map((publisher) => (
            <div className="c-rowlist__row" key={publisher.publisherId}>
              <div className="c-rowlist__main">
                <div className="c-rowlist__title">
                  <h3 className="c-rowlist__name">{publisher.displayName}</h3>
                  <Badge variant={statusBadgeVariant(publisher.status)}>
                    {statusLabel(publisher.status, locale)}
                  </Badge>
                  {publisher.roles.map((publisherRole) => (
                    <Badge key={publisherRole} variant="outline">
                      {roleLabel(publisherRole, locale)}
                    </Badge>
                  ))}
                </div>
                <p className="c-rowlist__id">
                  @{publisher.username} · <span className="c-mono">{publisher.publisherId}</span>
                </p>
                <dl className="c-admin-facts">
                  <div className="c-admin-facts__item">
                    <dt>{translateCopy("package")}</dt>
                    <dd>{publisher.packageCount}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>{translateCopy("published")}</dt>
                    <dd>{publisher.publishedPackageCount}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>{translateCopy("publishedVersion")}</dt>
                    <dd>{publisher.releaseCount}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>{translateCopy("recentActivity")}</dt>
                    <dd>{formatAdministrationDateTime(publisher.lastSeenAt, locale)}</dd>
                  </div>
                </dl>
              </div>
              <div className="c-rowlist__actions">
                <Button asChild variant="outline">
                  <NavigationLink href={publisherAdministrationDetailRoute(publisher.publisherId)}>
                    {translateCopy("viewDetails")}</NavigationLink>
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {pager}
    </section>
  );
}
