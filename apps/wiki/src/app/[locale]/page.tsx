import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { versionPath } from '@daoyuan/content/versioning';
import { wikiPublishedVersions } from '@/platform/catalog';

type RootSearchParams = Record<string, string | string[] | undefined>;

type PageProps = {
  searchParams?: Promise<RootSearchParams>;
};

/**
 * The landing redirect depends on each visitor's saved version, so it is never
 * stored. As a force-dynamic page it bypasses the shared Response Store before
 * lookup; the version pages it opens keep their shared cache.
 */
export const dynamic = 'force-dynamic';

function serializeSearchParams(searchParams: RootSearchParams | undefined): string {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(searchParams ?? {})) {
    if (typeof value === 'undefined') continue;
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else {
      params.append(key, value);
    }
  }

  return params.toString();
}

export default async function Page({ searchParams }: PageProps = {}) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined;

  const cookieStore = await cookies();
  const preferredVersion = cookieStore.get('default-version')?.value;
  const version = await wikiPublishedVersions.landing(preferredVersion);

  const targetPath = versionPath(version);
  const queryMap = { ...resolvedSearchParams };
  if (!preferredVersion) {
    queryMap.fromHome = 'true';
  }
  const query = serializeSearchParams(queryMap);

  redirect(query ? `${targetPath}?${query}` : targetPath);
}
