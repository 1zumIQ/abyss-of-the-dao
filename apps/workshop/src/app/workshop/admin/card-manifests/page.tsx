import { unstable_noStore as noStore } from 'next/cache';
import { notFound } from 'next/navigation';

import {
  AdministrationAccessNotice,
  AdministrationPage,
  CardManifestCatalog,
} from '@/modules/administration/ui';
import { cardManifestAdministrationRoute } from '@/modules/administration/routes';

import {
  AdministrationPageAccessError,
  captureAdministrationPageAccess,
  readCardManifestAdministrationPage,
} from '../_lib/page-data';
import { parseCardManifestCoreVersion } from '../_lib/query';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const revalidate = 0;

export default async function CardManifestAdministrationPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  noStore();
  const coreVersion = parseCardManifestCoreVersion(await searchParams);
  if (coreVersion === null) notFound();
  const view = await captureAdministrationPageAccess(
    () => readCardManifestAdministrationPage(coreVersion),
  );
  if (view instanceof AdministrationPageAccessError) {
    if (view.access === 'not_found') notFound();
    return (
      <AdministrationAccessNotice
        returnTo={cardManifestAdministrationRoute(coreVersion)}
      />
    );
  }
  return (
    <AdministrationPage
      lead="检查随代码发布的 Core 清单、组件、条目对应关系和内容校验值；如需修改，请通过代码评审。"
      section="card-manifests"
      title="卡片清单检查"
    >
      <CardManifestCatalog view={view} />
    </AdministrationPage>
  );
}
