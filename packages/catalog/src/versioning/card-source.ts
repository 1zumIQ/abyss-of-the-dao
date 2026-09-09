/** Path relative to Catalog Data; exact historical sources are never replaced. */
export function cardSourceFile<const CoreVersion extends string>(
  coreVersion: CoreVersion,
): `data/cards/${CoreVersion}/source.json` {
  return `data/cards/${coreVersion}/source.json`;
}
