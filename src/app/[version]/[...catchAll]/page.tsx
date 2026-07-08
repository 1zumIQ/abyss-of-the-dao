import { notFound, redirect } from 'next/navigation';
import { normalizeVersionKey } from '../../../config/versions';
import { loreEntryPath } from '../../../domain/loreRoute';
import { getLoreEntryRouteData } from '../../../server/lore-data';

type VersionCatchAllPageParams = {
  version: string;
  catchAll: string[];
};

export default async function VersionCatchAllPage({
  params,
}: {
  params: Promise<VersionCatchAllPageParams>;
}) {
  const { version: rawVersion, catchAll } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const legacyLoreEntry = await resolveLegacyLoreEntry(version, catchAll);
  if (legacyLoreEntry) {
    redirect(loreEntryPath(version, legacyLoreEntry.entry));
  }

  notFound();
}

async function resolveLegacyLoreEntry(
  version: NonNullable<ReturnType<typeof normalizeVersionKey>>,
  catchAll: string[],
) {
  if (catchAll[0] !== 'lore' || catchAll.length < 3) {
    return null;
  }

  const [, rawCategory, ...entrySegments] = catchAll;
  const rawEntry = entrySegments.join('/');

  return getLoreEntryRouteData(version, rawCategory, rawEntry);
}
