import { notFound } from 'next/navigation';

import { CardManifestData } from '@daoyuan/workshop-governance/administration/ui/data/CardManifestData';
import { parseCardManifestCoreVersion } from '../_lib/query';

export default async function CardManifestAdministrationPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const coreVersion = parseCardManifestCoreVersion(await searchParams);
  if (coreVersion === null) notFound();
  return <CardManifestData coreVersion={coreVersion} />;
}
