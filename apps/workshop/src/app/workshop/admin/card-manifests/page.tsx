import { unstable_noStore as noStore } from 'next/cache';
import { notFound } from 'next/navigation';

import {
  AdministrationAccessNotice,
  AdministrationPage,
  cardManifestAdministrationRoute,
  CardManifestCatalog,
} from '@/modules/administration/ui';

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
      lead="核对随代码仓库发布的 Core 清单、组件、条目绑定与内容校验值；变更只通过代码仓库评审。"
      section="card-manifests"
      title="CardManifest 校验"
    >
      <CardManifestCatalog view={view} />
    </AdministrationPage>
  );
}
