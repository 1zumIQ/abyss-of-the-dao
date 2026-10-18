import { notFound, redirect } from 'next/navigation';
import { normalizeVersionKey } from '@daoyuan/catalog/versioning';
import { loreEntryPath } from '@daoyuan/catalog/lore/routes';
import { getLoreEntryData } from '@/modules/catalog/lore/query';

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
  const data = await getLoreEntryData(version, rawCategory, rawEntry);
  if (!data) notFound();

  redirect(loreEntryPath(version, data.entry));
}
