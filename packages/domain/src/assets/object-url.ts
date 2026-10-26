export function workshopPublicDownloadUrl(url: string): string {
  const parsed = new URL(url);
  parsed.searchParams.set('download', '1');
  return parsed.toString();
}

export function isCanonicalWorkshopObjectUrl(
  url: string,
  pathname: string,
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
  pathname: string,
): boolean {
  return isCanonicalWorkshopObjectUrl(url, pathname)
    && workshopPublicDownloadUrl(url) === downloadUrl;
}

/**
 * Private provider metadata URLs may namespace the object pathname below a
 * bucket segment. The immutable server-owned pathname must remain the complete
 * final suffix, never merely a partial path match.
 */
export function isCanonicalWorkshopPrivateObjectUrl(
  url: string,
  pathname: string,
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
