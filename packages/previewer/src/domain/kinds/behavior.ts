import type { InstalledContentComparison } from '@daoyuan/previewer/domain/installed-content';
import type { PreviewerContentField } from './fields';
import type {
  WorkshopEntryOrderGroup,
  WorkshopInstallableEntryKind,
} from '@daoyuan/domain/entry-content/kinds';
import type { WorkshopControlledBody, WorkshopNativeBody } from '@daoyuan/domain/entry-content';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import type { ReleaseDocumentEntry } from '@daoyuan/domain/registry/release-document';
import type { WorkshopTavernObservableEntryV2, WorkshopTavernRegexV1 } from '@daoyuan/domain/tavern';
import type { WorkshopTavernSignedMarkerEntryV1 } from '@daoyuan/rules/tavern-apply';

import type { z } from 'zod';
import type { LocalEntryContentIdentityV1, LocalSnapshotV1 } from '@daoyuan/previewer/domain/local-snapshot';

/** A signed release entry that adds a body of the kind; a replacement owns none. */
type PreviewerReleaseEntry<Kind extends WorkshopInstallableEntryKind> = Extract<
  ReleaseDocumentEntry,
  { type: Kind; operation: 'add' }
>;

/** A built-in entry of the exact card, as its kind reads the registered source. */
export type PreviewerBuiltinEntry = Readonly<{
  defaultEnabled: boolean;
  sourceBinding: NonNullable<LocalSourceProjection['locator']>;
  /** The normalized Tavern Regex a manifest registers for a Regex entry. */
  tavernRegex?: WorkshopTavernRegexV1;
}>;

/**
 * The captured record a built-in entry's binding located while its Tavern
 * behavior still hashes to the published one: its observable behavior and
 * the locator Tavern states for it.
 */
export type PreviewerBuiltinCapture = PreviewerBuiltinEntry['sourceBinding'] & Readonly<{
  identity: LocalEntryContentIdentityV1;
}>;

type LocalSourceProjection =
  | LocalSnapshotV1['projection']['worldbooks'][number]
  | LocalSnapshotV1['projection']['regexes'][number]
  | LocalSnapshotV1['projection']['scripts'][number];

type CapturedTavern = NonNullable<LocalSnapshotV1['tavern']>;

type CapturedLedgerPackage = NonNullable<CapturedTavern['installation']>['packages'][number];
type CapturedLedgerEntry = CapturedLedgerPackage['entries'][number];

type ManagedSourceMarker = NonNullable<
  | CapturedTavern['worldbookSources'][number]['managed']
  | CapturedTavern['regexSources'][number]['managed']
  | CapturedTavern['scriptSources'][number]['managed']
>;

/**
 * Where installed entries are observed in a card file or Tavern capture: the
 * Tavern collection of their kind's order group. Worldbook and character
 * entries share the Worldbook source.
 */
export type PreviewerEntrySource = Readonly<{
  kind: WorkshopEntryOrderGroup;
  projections(snapshot: LocalSnapshotV1): readonly LocalSourceProjection[];
  /** A script has no marker. Only a captured Ledger proves it. */
  markerField: 'comment' | 'scriptName' | null;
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
  body(entry: PreviewerReleaseEntry<Kind>): WorkshopNativeBody<Kind>;
  controlled(body: WorkshopNativeBody<Kind>): WorkshopControlledBody<Kind>;
  /** The same comparison for a located built-in and a signed package entry. */
  compareContent(observed: unknown, expected: unknown): InstalledContentComparison;
  /**
   * The signed identity and content as a Tavern capture compares them. A kind
   * without it compares as the host loads it in both snapshot formats.
   */
  tavern?: Readonly<{
    observable(body: unknown): WorkshopTavernObservableEntryV2;
    schema: z.ZodType<WorkshopNativeBody<Kind>>;
  }>;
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
   * its registered locator; `comparable` puts a captured record and expected
   * content in the vocabulary `compareContent` reads, on controlled fields
   * and never the switch, or is null for another kind's record. It throws on
   * content that cannot be projected. A kind without
   * it has no built-in originals, so every patch to one blocks.
   */
  core?: Readonly<{
    original(
      entry: PreviewerBuiltinEntry,
      exactCapture: PreviewerBuiltinCapture | null,
    ): WorkshopEntryPatchJson | null;
    comparable(
      capture: LocalEntryContentIdentityV1,
      expected: WorkshopEntryPatchJson,
    ): Readonly<{ observed: unknown; expected: unknown }> | null;
  }>;
  /** Whether the metadata retained from the Ledger and physical entry matches the signed entry. */
  reusesLedgerMetadata(
    entry: Extract<CapturedLedgerEntry, { kind: Kind }>,
    definition: PreviewerReleaseEntry<Kind>,
    installed: CapturedLedgerPackage,
    sourceName: string | undefined,
  ): boolean;
}>;
