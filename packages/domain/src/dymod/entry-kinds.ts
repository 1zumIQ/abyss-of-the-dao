/**
 * Current Workshop entry kinds and the independent ordering each one belongs
 * to. Worldbook and Character entries share one Worldbook order; Regex and
 * script entries each keep their own. Ordering is deterministic storage and
 * presentation order, never a script execution order.
 */
export const WORKSHOP_ENTRY_KINDS = Object.freeze([
  'worldbook',
  'character',
  'regex',
  'script',
] as const);

export type WorkshopEntryKind = typeof WORKSHOP_ENTRY_KINDS[number];

const orderingKeyByKind = Object.freeze({
  worldbook: 'worldbookOrder',
  character: 'worldbookOrder',
  regex: 'regexOrder',
  script: 'scriptOrder',
} as const);

export type WorkshopEntryOrderingKey = typeof orderingKeyByKind[WorkshopEntryKind];

export function workshopEntryOrderingKey<Kind extends WorkshopEntryKind>(
  kind: Kind,
): typeof orderingKeyByKind[Kind] {
  return orderingKeyByKind[kind];
}

const orderGroupByKind = Object.freeze({
  worldbook: 'worldbook',
  character: 'worldbook',
  regex: 'regex',
  script: 'script',
} as const);

/** The persisted release-entry order group, named after its ordering. */
export function workshopEntryOrderGroup<Kind extends WorkshopEntryKind>(
  kind: Kind,
): typeof orderGroupByKind[Kind] {
  return orderGroupByKind[kind];
}

export type WorkshopEntryDefaultSource =
  | Readonly<{ type: 'worldbook' | 'character'; content: Readonly<{ worldbook: Readonly<{ enabled: boolean }> }> }>
  | Readonly<{ type: 'regex'; content: Readonly<{ disabled: boolean }> }>
  | Readonly<{ type: 'script'; content: Readonly<{ enabled: boolean }> }>;

/**
 * The author default switch. The native field in each body owns it; manifests,
 * ReleaseDocuments and resolver candidates only restate this value.
 */
export function workshopEntryDefaultEnabled(entry: WorkshopEntryDefaultSource): boolean {
  if (entry.type === 'regex') return !entry.content.disabled;
  if (entry.type === 'script') return entry.content.enabled;
  return entry.content.worldbook.enabled;
}

/**
 * Signed release inventory order: Worldbook and Character entries, then
 * Regex entries, then script entries, each in its ReleaseDocument order.
 * Ledgers and plan targets written from a release keep this order.
 */
export function workshopReleaseInventoryEntryIds(
  ordering: Readonly<{
    worldbookOrder: readonly string[];
    regexOrder: readonly string[];
    scriptOrder: readonly string[];
  }>,
): readonly string[] {
  return [...ordering.worldbookOrder, ...ordering.regexOrder, ...ordering.scriptOrder];
}

/**
 * Worldbook and Character entries share the entity body that owns Markdown
 * content and images. Regex and script bodies reference no package resources.
 */
export function isWorkshopEntityEntry<Entry extends Readonly<{ type: WorkshopEntryKind }>>(
  entry: Entry,
): entry is Extract<Entry, Readonly<{ type: 'worldbook' | 'character' }>> {
  return entry.type === 'worldbook' || entry.type === 'character';
}
