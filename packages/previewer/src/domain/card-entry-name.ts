/** Presentation-only comparison for current and historical diagnostic details. */
export function matchesCardEntrySourceName(
  sourceType: 'worldbook' | 'regex' | 'script',
  localName: string | null,
  expectedName: string,
): boolean {
  if (localName === null) return false;
  const name = sourceType === 'worldbook'
    ? localName.split(/\r?\n/u, 1)[0]
    : localName;
  return name === expectedName;
}
