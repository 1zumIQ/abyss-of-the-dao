import { notFound, redirect } from 'next/navigation';
import { normalizeVersionKey } from '@/modules/catalog/versioning';
import { loreEntryPath } from '@/modules/catalog/lore/routes';
import { getLoreEntryRouteData } from '../../../../server/lore-data';

type VersionLoreCatchAllPageParams = {
  version: string;
  catchAll: string[];
};

export default async function VersionLoreCatchAllPage({
  params,
}: {
  params: Promise<VersionLoreCatchAllPageParams>;
}) {
  const { version: rawVersion, catchAll } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  if (catchAll.length < 2) notFound();

  const [rawCategory, ...entrySegments] = catchAll;
  const rawEntry = entrySegments.join('/');
  const data = await getLoreEntryRouteData(version, rawCategory, rawEntry);
  if (!data) notFound();

  redirect(loreEntryPath(version, data.entry));
}
