/**
 * The live Workshop entry-kind vocabulary and each kind's frozen contract
 * facts. Only code that implements per-kind behavior imports this module;
 * versioned wire schemas reach kinds through `@daoyuan/domain/entry-content`,
 * whose frozen versions name their own kinds.
 *
 * Worldbook and Character entries share one Worldbook order; Regex and script
 * entries each keep their own. Ordering is deterministic storage and
 * presentation order, never a script execution order.
 */
export const WORKSHOP_ENTRY_KINDS = Object.freeze([
  'worldbook',
  'character',
  'regex',
  'script',
] as const);

export type WorkshopEntryKind = typeof WORKSHOP_ENTRY_KINDS[number];

/**
 * Contract facts per kind. Shipped facts are immutable across entry-content
 * versions in this global table: changing one would alter how older tags are
 * read and requires an explicit per-version fact design. `installable` says
 * whether the Tavern host installs the kind: only installable kinds appear in
 * apply plans, Installation Ledgers and Previewer installation state.
 */
export const WORKSHOP_ENTRY_KIND_FACTS = Object.freeze({
  worldbook: Object.freeze({
    introducedIn: 1,
    orderingKey: 'worldbookOrder',
    orderGroup: 'worldbook',
    archiveDirectory: 'worldbooks',
    installable: true,
  }),
  character: Object.freeze({
    introducedIn: 1,
    orderingKey: 'worldbookOrder',
    orderGroup: 'worldbook',
    archiveDirectory: 'characters',
    installable: true,
  }),
  regex: Object.freeze({
    introducedIn: 1,
    orderingKey: 'regexOrder',
    orderGroup: 'regex',
    archiveDirectory: 'regex',
    installable: true,
  }),
  script: Object.freeze({
    introducedIn: 2,
    orderingKey: 'scriptOrder',
    orderGroup: 'script',
    archiveDirectory: 'scripts',
    installable: true,
  }),
} as const);

type KindFacts = typeof WORKSHOP_ENTRY_KIND_FACTS;

export type WorkshopEntryOrderingKey = KindFacts[WorkshopEntryKind]['orderingKey'];
export type WorkshopEntryOrderGroup = KindFacts[WorkshopEntryKind]['orderGroup'];

/** Kinds the Tavern host installs. */
export type WorkshopInstallableEntryKind = {
  [Kind in WorkshopEntryKind]: KindFacts[Kind]['installable'] extends true ? Kind : never
}[WorkshopEntryKind];
