/**
 * The live Workshop entry-kind vocabulary and each kind's frozen contract
 * facts. Only code that implements per-kind behavior imports this module;
 * versioned wire schemas reach kinds through `@daoyuan/domain/entry-content`,
 * whose frozen versions name their own kinds.
 *
 * A kind's order group is the Tavern collection its entries live in, and each
 * collection keeps one order: Worldbook and Character entries share the
 * Worldbook and its order; Regex and script entries each keep their own.
 * Ordering is deterministic storage and presentation order, never a script
 * execution order.
 */
export const WORKSHOP_ENTRY_KINDS = Object.freeze([
  'worldbook',
  'character',
  'regex',
  'script',
] as const);

export type WorkshopEntryKind = typeof WORKSHOP_ENTRY_KINDS[number];

const entityIdentityPointers = Object.freeze(['/displayName', '/worldbook/id', '/worldbook/comment'] as const);

/** A patch preserves the installed title, including the absence of routing on older entries. */
export const ENTITY_PATCH_IDENTITY_POINTERS = Object.freeze([...entityIdentityPointers, '/mvuScope'] as const);

/**
 * Contract facts per kind. Shipped facts are immutable across entry-content
 * versions in this global table: changing one would alter how older tags are
 * read and requires an explicit per-version fact design. `installable` says
 * whether the Tavern host installs the kind: only installable kinds appear in
 * apply plans, Installation Ledgers and Previewer installation state.
 * `entity` says whether entries share the entity body, a Worldbook entry that
 * owns Markdown content and package images. `resource` says whether
 * authoring keeps the content in an immutable private resource. `wikiKind` is
 * the Wiki document kind of an entry, null when the Wiki documents none.
 * `identityPointers` are the JSON Pointers into a kind's content that identify
 * the entry and therefore stay fixed under a `replace` patch: the Worldbook UID
 * and its lookup comment (EJS reads a disabled entry by that name), the entity
 * display name, the Regex host ID and script name, and the script name.
 * `defaultPointer` names the native switch that states the author default.
 */
export const WORKSHOP_ENTRY_KIND_FACTS = Object.freeze({
  worldbook: Object.freeze({
    introducedIn: 1,
    orderingKey: 'worldbookOrder',
    orderGroup: 'worldbook',
    archiveDirectory: 'worldbooks',
    installable: true,
    entity: true,
    resource: false,
    wikiKind: 'lore',
    identityPointers: entityIdentityPointers,
    defaultPointer: '/worldbook/enabled',
  }),
  character: Object.freeze({
    introducedIn: 1,
    orderingKey: 'worldbookOrder',
    orderGroup: 'worldbook',
    archiveDirectory: 'characters',
    installable: true,
    entity: true,
    resource: false,
    wikiKind: 'character',
    identityPointers: entityIdentityPointers,
    defaultPointer: '/worldbook/enabled',
  }),
  regex: Object.freeze({
    introducedIn: 1,
    orderingKey: 'regexOrder',
    orderGroup: 'regex',
    archiveDirectory: 'regex',
    installable: true,
    entity: false,
    resource: true,
    wikiKind: null,
    identityPointers: Object.freeze(['/id', '/scriptName'] as const),
    defaultPointer: '/disabled',
  }),
  script: Object.freeze({
    introducedIn: 2,
    orderingKey: 'scriptOrder',
    orderGroup: 'script',
    archiveDirectory: 'scripts',
    installable: true,
    entity: false,
    resource: true,
    wikiKind: null,
    identityPointers: Object.freeze(['/name'] as const),
    defaultPointer: '/enabled',
  }),
} as const);

type KindFacts = typeof WORKSHOP_ENTRY_KIND_FACTS;

export type WorkshopEntryOrderingKey = KindFacts[WorkshopEntryKind]['orderingKey'];
export type WorkshopEntryOrderGroup = KindFacts[WorkshopEntryKind]['orderGroup'];

/** Kinds the Tavern host installs. */
export type WorkshopInstallableEntryKind = {
  [Kind in WorkshopEntryKind]: KindFacts[Kind]['installable'] extends true ? Kind : never
}[WorkshopEntryKind];

/** Kinds that share the entity body, Worldbook and Character. */
export type WorkshopEntityEntryKind = {
  [Kind in WorkshopEntryKind]: KindFacts[Kind]['entity'] extends true ? Kind : never
}[WorkshopEntryKind];

/** Kinds the Wiki documents, Worldbook (as Lore) and Character. */
export type WorkshopWikiDocumentedEntryKind = {
  [Kind in WorkshopEntryKind]: KindFacts[Kind]['wikiKind'] extends null ? never : Kind
}[WorkshopEntryKind];
