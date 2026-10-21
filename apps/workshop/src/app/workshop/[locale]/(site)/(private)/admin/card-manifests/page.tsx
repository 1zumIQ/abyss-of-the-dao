import { notFound } from 'next/navigation';

import { AdministrationCardManifestData } from '@/modules/administration/ui/data/AdministrationCardManifestData';
import { parseCardManifestCoreVersion } from '../_lib/query';

export default async function CardManifestAdministrationPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const coreVersion = parseCardManifestCoreVersion(await searchParams);
  if (coreVersion === null) notFound();
  return <AdministrationCardManifestData coreVersion={coreVersion} />;
}
