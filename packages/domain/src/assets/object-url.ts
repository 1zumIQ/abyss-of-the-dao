/**
 * Parses an HTTPS URL that has one spelling and no credentials or fragment, or
 * returns null. Every stored, signed or rendered object URL must be one; the
 * caller adds what it knows of the query and pathname.
 */
export function canonicalHttpsUrl(value: string): URL | null {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:'
      && parsed.username === ''
      && parsed.password === ''
      && parsed.hash === ''
      && parsed.toString() === value
      ? parsed
      : null;
  } catch {
    return null;
  }
}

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
  const parsed = canonicalHttpsUrl(url);
  return parsed !== null && parsed.search === '' && parsed.pathname.endsWith(`/${pathname}`);
}
