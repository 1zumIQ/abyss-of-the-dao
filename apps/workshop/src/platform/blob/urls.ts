import 'server-only';

import type { ServerOwnedBlobPathname } from './pathnames';

export function workshopPublicDownloadUrl(url: string): string {
  const parsed = new URL(url);
  parsed.searchParams.set('download', '1');
  return parsed.toString();
}

export function isCanonicalWorkshopObjectUrl(
  url: string,
  pathname: ServerOwnedBlobPathname | string,
): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:'
      && parsed.username === ''
      && parsed.password === ''
      && parsed.pathname === `/${pathname}`
      && parsed.search === ''
      && parsed.hash === '';
  } catch {
    return false;
  }
}

export function isCanonicalWorkshopPublicUrlPair(
  url: string,
  downloadUrl: string,
  pathname: ServerOwnedBlobPathname | string,
): boolean {
  return isCanonicalWorkshopObjectUrl(url, pathname)
    && workshopPublicDownloadUrl(url) === downloadUrl;
}

export function isCanonicalWorkshopPrivateObjectUrl(
  url: string,
  pathname: ServerOwnedBlobPathname | string,
): boolean {
  try {
    const parsed = new URL(url);
    const suffix = `/${pathname}`;
    return parsed.protocol === 'https:'
      && parsed.username === ''
      && parsed.password === ''
      && parsed.search === ''
      && parsed.hash === ''
      && parsed.toString() === url
      && (parsed.pathname === suffix || parsed.pathname.endsWith(suffix));
  } catch {
    return false;
  }
}
