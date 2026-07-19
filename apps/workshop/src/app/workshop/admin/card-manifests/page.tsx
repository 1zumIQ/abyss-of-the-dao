import { unstable_noStore as noStore } from 'next/cache';
import { notFound } from 'next/navigation';

import {
  AdministrationAccessNotice,
  AdministrationPage,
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
    return <AdministrationAccessNotice />;
  }
  return (
    <AdministrationPage
      lead="核对 Git 发布的 Core manifest、component 图、entry bindings 与内容哈希；变更仍只通过仓库代码评审。"
      title="CardManifest 校验"
    >
      <CardManifestCatalog view={view} />
    </AdministrationPage>
  );
}
