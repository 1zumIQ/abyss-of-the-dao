import { unstable_noStore as noStore } from 'next/cache';
import { notFound } from 'next/navigation';

import {
  AdministrationAccessNotice,
  AdministrationPage,
  PublisherList,
} from '@/modules/administration/ui';
import { publisherAdministrationListRoute } from '@/modules/administration/routes';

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
      lead="查看发布者的账号状态、权限、发布记录和操作记录，并根据需要调整。"
      section="publishers"
      title="发布者管理"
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
