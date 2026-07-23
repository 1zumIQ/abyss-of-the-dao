import { unstable_noStore as noStore } from 'next/cache';
import { notFound } from 'next/navigation';

import {
  AdministrationAccessNotice,
  AdministrationPage,
  PackageGovernance,
} from '@/modules/administration/ui';
import { packageGovernanceRoute } from '@/modules/administration/routes';

import {
  AdministrationPageAccessError,
  captureAdministrationPageAccess,
} from '../_lib/page-data';
import { readPackageGovernancePage } from '../_lib/package-governance-page-data';
import { parsePackageGovernancePageQuery } from '../_lib/package-governance-query';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const revalidate = 0;

export default async function WorkshopPackageGovernancePage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  noStore();
  const query = parsePackageGovernancePageQuery(await searchParams);
  if (!query) notFound();
  const packages = await captureAdministrationPageAccess(
    () => readPackageGovernancePage(query),
  );
  if (packages instanceof AdministrationPageAccessError) {
    if (packages.access === 'not_found') notFound();
    return (
      <AdministrationAccessNotice
        returnTo={packageGovernanceRoute({
          cursor: query.cursor,
          deletion: query.deletion,
          packageType: query.packageType,
        })}
      />
    );
  }
  return (
    <AdministrationPage
      lead="查看和管理已发布的 MOD 与 DLC。下架或恢复操作都可以撤销，公开目录会随后同步。"
      section="packages"
      title="内容管理"
    >
      <PackageGovernance
        deletion={query.deletion}
        nextHref={packages.nextCursor ? packageGovernanceRoute({
          cursor: packages.nextCursor,
          deletion: query.deletion,
          packageType: query.packageType,
        }) : null}
        packageType={query.packageType}
        packages={packages}
      />
    </AdministrationPage>
  );
}
