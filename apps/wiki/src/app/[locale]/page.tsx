import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { DEFAULT_VERSION_KEY } from '@daoyuan/catalog/versioning/policy';
import {
  normalizeVersionKey,
  versionPath,
} from '@daoyuan/catalog/versioning/normalization';

type RootSearchParams = Record<string, string | string[] | undefined>;

type PageProps = {
  searchParams?: Promise<RootSearchParams>;
};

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
  const version = (preferredVersion && normalizeVersionKey(preferredVersion)) || DEFAULT_VERSION_KEY;

  const targetPath = versionPath(version);
  const queryMap = { ...resolvedSearchParams };
  if (!preferredVersion) {
    queryMap.fromHome = 'true';
  }
  const query = serializeSearchParams(queryMap);

  redirect(query ? `${targetPath}?${query}` : targetPath);
}
