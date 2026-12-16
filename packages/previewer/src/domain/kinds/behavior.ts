import type {
  WorkshopEntryOrderGroup,
  WorkshopInstallableEntryKind,
} from '@daoyuan/domain/entry-content/kinds';
import type {
  RegexEntryV1,
  ScriptEntryV1,
  WorldbookEntryV1,
} from '@daoyuan/domain/entry-content/kind-content';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import type { ReleaseDocumentEntry } from '@daoyuan/domain/registry/release-document';
import type { WorkshopTavernObservableEntryV2, WorkshopTavernRegexV1 } from '@daoyuan/domain/tavern';
import type { WorkshopTavernSignedMarkerEntryV1 } from '@daoyuan/rules/tavern-apply';

import type { LocalJsonObject } from '@daoyuan/previewer/domain/bounded-json';
import type {
  LocalEntryContentIdentityV1,
  LocalSnapshotV1,
} from '@daoyuan/previewer/domain/local-snapshot';

/** The native body a signed release entry of each kind controls. */
type PreviewerEntryBodies = Readonly<{
  worldbook: WorldbookEntryV1;
  character: WorldbookEntryV1;
  regex: RegexEntryV1;
  script: ScriptEntryV1;
}>;

export type PreviewerEntryBody<Kind extends WorkshopInstallableEntryKind> = PreviewerEntryBodies[Kind];

/** A signed release entry that adds a body of the kind; a replacement owns none. */
type PreviewerReleaseEntry<Kind extends WorkshopInstallableEntryKind> = Extract<
  ReleaseDocumentEntry,
  { type: Kind; operation: 'add' }
>;

/** The release-controlled fields of one body; marker, identity and switch are excluded. */
export type PreviewerControlledValue<Kind extends WorkshopInstallableEntryKind> = Readonly<
  Partial<PreviewerEntryBody<Kind>>
>;

/** A built-in entry of the exact card, as its kind reads the registered source. */
export type PreviewerBuiltinEntry = Readonly<{
  defaultEnabled: boolean;
  sourceBinding: Readonly<{ sourceId: string | number; sourceName: string }>;
  /** The normalized Tavern Regex a manifest registers for a Regex entry. */
  tavernRegex?: WorkshopTavernRegexV1;
}>;

/**
 * The captured record a built-in entry's binding located while its Tavern
 * behavior still hashes to the published one: its observable behavior and
 * the locator Tavern states for it.
 */
export type PreviewerBuiltinCapture = Readonly<{
  identity: LocalEntryContentIdentityV1;
  sourceId: string | number;
  sourceName: string;
}>;

/** One controlled field of the bounded entry detail. */
export type PreviewerContentField = Readonly<{
  key: string;
  fieldId: string;
  label: string;
}>;

type LocalSourceProjection =
  | LocalSnapshotV1['projection']['worldbooks'][number]
  | LocalSnapshotV1['projection']['regexes'][number]
  | LocalSnapshotV1['projection']['scripts'][number];

type CapturedTavern = NonNullable<LocalSnapshotV1['tavern']>;

type CapturedLedgerEntry = NonNullable<
  CapturedTavern['installation']
>['packages'][number]['entries'][number];

type ManagedSourceMarker = NonNullable<
  | CapturedTavern['worldbookSources'][number]['managed']
  | CapturedTavern['regexSources'][number]['managed']
  | CapturedTavern['scriptSources'][number]['managed']
>;

/** The card records of a local snapshot, by source array. */
type PreviewerCardRecords = Readonly<{
  worldbooks: readonly unknown[];
  regexes: readonly unknown[];
}>;

/** A local record of an installed entry, with its projected switch and identity. */
type PreviewerLocatedSource = Readonly<{
  raw: LocalJsonObject;
  enabled: boolean | null;
  contentIdentity: LocalEntryContentIdentityV1 | null;
}>;

/**
 * Where installed entries are observed in a card file or Tavern capture: the
 * Tavern collection of their kind's order group. Worldbook and character
 * entries share the Worldbook source.
 */
export type PreviewerEntrySource = Readonly<{
  kind: WorkshopEntryOrderGroup;
  projections(snapshot: LocalSnapshotV1): readonly LocalSourceProjection[];
  /**
   * The card records and field holding a release marker. A script carries no
   * marker, so only a captured Ledger proves it.
   */
  marker: Readonly<{ records: keyof PreviewerCardRecords; field: 'comment' | 'scriptName' }> | null;
  /** The local record at a source index; null when it is absent or not a record. */
  locate(
    snapshot: LocalSnapshotV1,
    sourceIndex: number,
    cardRecords: () => PreviewerCardRecords,
  ): PreviewerLocatedSource | null;
  /** The managed marker a Tavern capture recorded for a source, with its placement checks. */
  managed(snapshot: LocalSnapshotV1, sourceIndex: number): Readonly<{
    marker: ManagedSourceMarker;
    /** Whether the managed source sits where its kind is written. */
    placed: boolean;
    /** Whether the Ledger entry records this source's host identity. */
    recordedBy(entry: CapturedLedgerEntry): boolean;
  }> | null;
  /** Whether a Ledger entry's host identity is the source at this index. */
  locatesLedgerEntry(
    snapshot: LocalSnapshotV1,
    sourceIndex: number,
    entry: CapturedLedgerEntry,
  ): boolean;
  /** An absent projection cannot prove absence when its stored item is unreadable. */
  unreadable?(snapshot: LocalSnapshotV1): boolean;
}>;

/**
 * What the Previewer does differently per entry kind: content normalization
 * and identity, the local switch, detail fields, installed recognition and the
 * Ledger metadata a plan may reuse.
 */
export type PreviewerEntryKind<Kind extends WorkshopInstallableEntryKind> = Readonly<{
  source: PreviewerEntrySource;
  body(entry: PreviewerReleaseEntry<Kind>): PreviewerEntryBody<Kind>;
  controlled(body: PreviewerEntryBody<Kind>): PreviewerControlledValue<Kind>;
  /**
   * The signed identity and content as a Tavern capture compares them. A kind
   * without it compares as the host loads it in both snapshot formats.
   */
  tavern?: Readonly<{
    observable(body: PreviewerEntryBody<Kind>): WorkshopTavernObservableEntryV2;
    parse(candidate: unknown): PreviewerEntryBody<Kind>;
  }>;
  /** The local record's controlled content; null when it is not a valid body. */
  normalize(
    raw: LocalJsonObject,
    body: PreviewerEntryBody<Kind>,
    original: PreviewerControlledValue<Kind>,
  ): PreviewerControlledValue<Kind> | null;
  /**
   * Whether controlled fields compare and restore whole, so local nested keys
   * the release lacks stay visible and are replaced on restore.
   */
  wholeFields: boolean;
  /** The local switch field; an inverted field stores `disabled`. */
  switchField: Readonly<{ key: 'enabled' | 'disabled'; inverted: boolean }>;
  fields: readonly PreviewerContentField[];
  /**
   * The signed entry its release marker proves. A kind without a marker is
   * proven only by a captured Ledger.
   */
  signedMarker?(definition: PreviewerReleaseEntry<Kind>): WorkshopTavernSignedMarkerEntryV1;
  /**
   * The kind's built-in entries as in-place replacement targets. `original`
   * restores the exact published Entry Content from registered card source
   * with the Rules inverse projection the Tavern host also uses, reading the
   * captured record only while it still equals the published hash and keeps
   * its registered locator; `matches` compares a captured record with
   * expected content on controlled fields, never the switch. A kind without
   * it has no built-in originals, so every patch to one blocks.
   */
  core?: Readonly<{
    original(
      entry: PreviewerBuiltinEntry,
      exactCapture: PreviewerBuiltinCapture | null,
    ): WorkshopEntryPatchJson | null;
    matches(capture: LocalEntryContentIdentityV1, expected: WorkshopEntryPatchJson): boolean | null;
  }>;
  /** Whether the Ledger's recorded metadata equals the signed entry, so a plan may omit evidence. */
  reusesLedgerMetadata(
    entry: Extract<CapturedLedgerEntry, { kind: Kind }>,
    definition: PreviewerReleaseEntry<Kind>,
  ): boolean;
}>;
