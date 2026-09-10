/** Worldbook annotations follow the first LF/CRLF; Regex names stay exact. */
export function matchesCardEntrySourceName(
  sourceType: 'worldbook' | 'regex',
  localName: string | null,
  expectedName: string,
): boolean {
  if (localName === null) return false;
  const name = sourceType === 'worldbook'
    ? localName.split(/\r?\n/u, 1)[0]
    : localName;
  return name === expectedName;
}
