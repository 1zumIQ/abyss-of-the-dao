import { unstable_noStore as noStore } from 'next/cache';
import { notFound } from 'next/navigation';

import {
  workshopModerationPackageRecordIdSchema,
} from '@/modules/moderation/domain';
import {
  AdministrationAccessNotice,
  AdministrationPage,
  packageReleaseGovernanceRoute,
  ReleaseGovernance,
} from '@/modules/administration/ui';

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
      lead="查看并独立治理精确 Release 的公开可用性；版本与制品不可变，状态变化会进入审计和 Registry 发布队列。"
      section="packages"
      showAdminLinks={false}
      title="Release 治理"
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
