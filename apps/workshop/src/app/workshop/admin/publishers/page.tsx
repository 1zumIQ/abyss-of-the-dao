import { unstable_noStore as noStore } from 'next/cache';
import { notFound } from 'next/navigation';

import {
  AdministrationAccessNotice,
  AdministrationPage,
  PublisherList,
  publisherAdministrationListRoute,
} from '@/modules/administration/ui';

import {
  AdministrationPageAccessError,
  captureAdministrationPageAccess,
  readPublisherAdministrationListPage,
} from '../_lib/page-data';
import { parsePublisherAdministrationListQuery } from '../_lib/query';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const revalidate = 0;

export default async function PublisherAdministrationListPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  noStore();
  const query = parsePublisherAdministrationListQuery(await searchParams);
  if (!query) notFound();
  const publishers = await captureAdministrationPageAccess(
    () => readPublisherAdministrationListPage(query),
  );
  if (publishers instanceof AdministrationPageAccessError) {
    if (publishers.access === 'not_found') notFound();
    return (
      <AdministrationAccessNotice
        returnTo={publisherAdministrationListRoute({
          cursor: query.cursor,
          role: query.role,
          status: query.status,
        })}
      />
    );
  }
  const nextHref = publishers.nextCursor === null ? null : publisherAdministrationListRoute({
    cursor: publishers.nextCursor,
    role: query.role,
    status: query.status,
  });
  return (
    <AdministrationPage
      lead="查看当前发布者状态、角色、发布历史与审计记录，并执行最小必要的治理操作。"
      section="publishers"
      title="发布者治理"
    >
      <PublisherList
        nextHref={nextHref}
        publishers={publishers}
        role={query.role}
        status={query.status}
      />
    </AdministrationPage>
  );
}
