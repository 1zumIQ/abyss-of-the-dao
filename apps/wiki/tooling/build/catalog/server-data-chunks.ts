/** Keep catalog records lazy by version without emitting a module per record. */
export function catalogServerChunkName(moduleId: string): string | null {
  const match = /[/\\]packages[/\\]data[/\\]generated[/\\]catalog[/\\](v\d+)[/\\](characters|lore)[/\\]\d+\.json(?:\?|$)/u.exec(moduleId);
  return match ? `catalog-${match[1]}-${match[2]}` : null;
}
