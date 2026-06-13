import { redirect } from 'next/navigation';
import { DEFAULT_VERSION_KEY } from '../config/versions';
import { versionPath } from '../domain/characterRoute';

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
  const targetPath = versionPath(DEFAULT_VERSION_KEY);
  const query = serializeSearchParams(resolvedSearchParams);

  redirect(query ? `${targetPath}?${query}` : targetPath);
}
