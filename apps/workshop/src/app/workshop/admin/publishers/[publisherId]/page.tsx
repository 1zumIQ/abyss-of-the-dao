import { publisherIdSchema } from '@/modules/content/domain';
import { unstable_noStore as noStore } from 'next/cache';
import { notFound } from 'next/navigation';

import {
  AdministrationAccessNotice,
  AdministrationPage,
  PublisherDetail,
} from '@/modules/administration/ui';
import { publisherAdministrationDetailRoute } from '@/modules/administration/routes';

import {
  AdministrationPageAccessError,
  captureAdministrationPageAccess,
  readPublisherAdministrationDetailPage,
} from '../../_lib/page-data';
import { parsePublisherAdministrationDetailQueries } from '../../_lib/query';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const revalidate = 0;

export default async function PublisherAdministrationDetailPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ publisherId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  noStore();
  const parsedPublisherId = publisherIdSchema.safeParse((await params).publisherId);
  const queries = parsePublisherAdministrationDetailQueries(await searchParams);
  if (!parsedPublisherId.success || !queries) notFound();
  const publisherId = parsedPublisherId.data;
  const base = {
    punishmentCursorEventId: queries.punishments.cursor?.eventId,
    punishmentCursorOccurredAt: queries.punishments.cursor?.occurredAt,
    releaseCursorPackageId: queries.releases.cursor?.packageId,
    releaseCursorPublishedAt: queries.releases.cursor?.publishedAt,
    releaseCursorVersion: queries.releases.cursor?.version,
    roleCursorEventId: queries.roles.cursor?.eventId,
    roleCursorOccurredAt: queries.roles.cursor?.occurredAt,
  };
  const data = await captureAdministrationPageAccess(
    () => readPublisherAdministrationDetailPage(publisherId, queries),
  );
  if (data instanceof AdministrationPageAccessError) {
    if (data.access === 'not_found') notFound();
    return (
      <AdministrationAccessNotice
        returnTo={publisherAdministrationDetailRoute(publisherId, base)}
      />
    );
  }

  const nextHrefs = {
    punishments: data.punishments.nextCursor === null ? null : publisherAdministrationDetailRoute(
      publisherId,
      {
        ...base,
        punishmentCursorEventId: data.punishments.nextCursor.eventId,
        punishmentCursorOccurredAt: data.punishments.nextCursor.occurredAt,
      },
    ),
    releases: data.releases.nextCursor === null ? null : publisherAdministrationDetailRoute(
      publisherId,
      {
        ...base,
        releaseCursorPackageId: data.releases.nextCursor.packageId,
        releaseCursorPublishedAt: data.releases.nextCursor.publishedAt,
        releaseCursorVersion: data.releases.nextCursor.version,
      },
    ),
    roles: data.roleHistory.nextCursor === null ? null : publisherAdministrationDetailRoute(
      publisherId,
      {
        ...base,
        roleCursorEventId: data.roleHistory.nextCursor.eventId,
        roleCursorOccurredAt: data.roleHistory.nextCursor.occurredAt,
      },
    ),
  };

  return (
    <AdministrationPage
      lead="每次修改账号状态或权限时，系统都会重新检查当前管理员权限，并确认页面内容没有过期。"
      section="publishers"
      title="发布者详情"
    >
      <PublisherDetail {...data} nextHrefs={nextHrefs} />
    </AdministrationPage>
  );
}
