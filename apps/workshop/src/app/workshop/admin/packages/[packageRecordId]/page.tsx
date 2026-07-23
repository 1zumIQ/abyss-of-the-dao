import { unstable_noStore as noStore } from 'next/cache';
import { notFound } from 'next/navigation';

import {
  workshopModerationPackageRecordIdSchema,
} from '@/modules/moderation/domain';
import {
  AdministrationAccessNotice,
  AdministrationPage,
  ReleaseGovernance,
} from '@/modules/administration/ui';
import { packageReleaseGovernanceRoute } from '@/modules/administration/routes';

import {
  AdministrationPageAccessError,
  captureAdministrationPageAccess,
} from '../../_lib/page-data';
import {
  readPackageReleaseGovernancePage,
} from '../../_lib/package-release-governance-page-data';
import {
  parsePackageReleaseGovernancePageQuery,
} from '../../_lib/package-release-governance-query';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const revalidate = 0;

export default async function WorkshopPackageReleaseGovernancePage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<Readonly<{ packageRecordId: string }>>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  noStore();
  const [{ packageRecordId: rawPackageRecordId }, rawQuery] = await Promise.all([
    params,
    searchParams,
  ]);
  const packageRecordId = workshopModerationPackageRecordIdSchema.safeParse(
    rawPackageRecordId,
  );
  const query = parsePackageReleaseGovernancePageQuery(rawQuery);
  if (!packageRecordId.success || !query) notFound();

  const releases = await captureAdministrationPageAccess(
    () => readPackageReleaseGovernancePage(packageRecordId.data, query),
  );
  if (releases instanceof AdministrationPageAccessError) {
    if (releases.access === 'not_found') notFound();
    return (
      <AdministrationAccessNotice
        returnTo={packageReleaseGovernanceRoute(packageRecordId.data, {
          cursor: query.cursor,
        })}
      />
    );
  }
  if (releases === null) notFound();

  return (
    <AdministrationPage
      lead="单独设置各个正式版本是否公开。版本文件不会被修改，状态变化会记录并同步到公开目录。"
      section="packages"
      title="版本管理"
    >
      <ReleaseGovernance
        nextHref={releases.nextCursor
          ? packageReleaseGovernanceRoute(packageRecordId.data, {
              cursor: releases.nextCursor,
            })
          : null}
        releases={releases}
      />
    </AdministrationPage>
  );
}
