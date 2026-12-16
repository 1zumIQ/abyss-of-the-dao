import type { BuiltinOf, CoreKindOriginal } from './core';
import type { indexWorkshopTavernMarkers } from '@daoyuan/rules/tavern-apply';
import type {
  WorkshopTavernApplyPlan,
  WorkshopTavernObservedRegexV1,
} from '@daoyuan/domain/tavern';
import type { WorkshopTavernObservedScriptV1 } from '@daoyuan/domain/tavern/helper-script';

import type {
  WorkshopTavernHostWorldbookEntry,
  WorkshopTavernInstallationLedger,
} from '../../domain';
import type {
  PackageTargetReplacement,
  MaterializedSourceRegexEntry,
  MaterializedSourceScriptEntry,
  PlanEntryIdentity,
  ResolvedRegexEntry,
  ResolvedScriptEntry,
  ResolvedWorldbookEntry,
} from '../support';
import type {
  WorkshopDymodVerifiedRegistryRelease,
  WorkshopDymodVerifiedReleaseEntry as VerifiedMaterialEntry,
  WorkshopDymodVerifiedReleaseMaterial as VerifiedRelease,
} from '@daoyuan/rules/transport/verifier';

export type VerifiedEvidence = Readonly<{
  release: WorkshopDymodVerifiedRegistryRelease;
  material: VerifiedRelease;
}>;

type LedgerPackage = WorkshopTavernInstallationLedger['packages'][number];

export type LedgerInventoryEntry = LedgerPackage['entries'][number];

type LocatedLedgerInventoryEntry = LedgerInventoryEntry & Readonly<{
  packageId: string;
  version: string;
  artifactSha256: string;
}>;

/** What per-kind materialization reads of the capture record. */
export type CapturedHost = Readonly<{
  state: Readonly<{ regexes: readonly WorkshopTavernObservedRegexV1[] }>;
  /** Null when the host cannot read and install Tavern Helper scripts. */
  characterScriptCapture: unknown;
  managedWorldbook: Readonly<{ name: string }> | null;
  inventory: Readonly<{
    entries: ReadonlyMap<string, LocatedLedgerInventoryEntry>;
    regexesById: ReadonlyMap<string, LocatedLedgerInventoryEntry | null>;
  }> | null;
}>;

type PlanSourcePackage = WorkshopTavernApplyPlan['source']['packages'][number];

/** The entry kinds a plan installs, as the host ABI names them. */
export type TavernRuntimeKind = PlanSourcePackage['entries'][number]['kind'];

type PlanTargetPackage = WorkshopTavernApplyPlan['target']['packages'][number];

/** Plan source materialization state shared by every entry. */
export type SourceMaterialization = Readonly<{
  capture: CapturedHost;
  evidence: ReadonlyMap<string, VerifiedEvidence>;
  /** Each captured managed entry by logical entry key; null marks an ambiguous one. */
  managedEntries: Readonly<{
    worldbooks: ReadonlyMap<string, WorkshopTavernHostWorldbookEntry | null>;
    regexes: ReadonlyMap<string, WorkshopTavernObservedRegexV1 | null>;
    scripts: ReadonlyMap<string, WorkshopTavernObservedScriptV1 | null>;
  }>;
  markers: ReturnType<typeof indexWorkshopTavernMarkers<
    WorkshopTavernObservedRegexV1, WorkshopTavernHostWorldbookEntry
  >>;
  worldbookEntries: ResolvedWorldbookEntry[];
  regexes: MaterializedSourceRegexEntry[];
  scripts: MaterializedSourceScriptEntry[];
  claimedWorldbookEntries: Set<string>;
  claimedRegexIds: Set<string>;
  claimedScriptIds: Set<string>;
}>;

/** A source entry of a release the captured Ledger records exactly. */
type LedgerSourceEntry<Kind extends TavernRuntimeKind> = Readonly<{
  pkg: PlanSourcePackage;
  installed: LedgerPackage;
  selectedReleaseKey: string;
  entry: PlanSourcePackage['entries'][number] & Readonly<{ kind: Kind }>;
  identity: PlanEntryIdentity;
}>;

/** A source entry of a release only its markers prove. */
type MarkerSourceEntry<Kind extends TavernRuntimeKind> = Readonly<{
  pkg: PlanSourcePackage;
  verified: VerifiedEvidence;
  entry: PlanSourcePackage['entries'][number] & Readonly<{ kind: Kind }>;
  signed: Extract<VerifiedMaterialEntry, { kind: Kind }>;
  identity: PlanEntryIdentity;
}>;

/** Plan target materialization state shared by every entry. */
export type TargetMaterialization = Readonly<{
  capture: CapturedHost;
  sourceWorldbooks: ReadonlyMap<string, ResolvedWorldbookEntry>;
  sourceRegexes: ReadonlyMap<string, MaterializedSourceRegexEntry>;
  sourceScripts: ReadonlyMap<string, MaterializedSourceScriptEntry>;
  ledgerPackages: ReadonlyMap<string, LedgerPackage>;
  allocateUid: () => number;
  occupiedRegexIds: Set<string>;
  occupiedScriptIds: Set<string>;
  createRegexId: () => string;
  createScriptId: () => string;
  /** The in-place replacements of package-owned target entries, by entry key. */
  replacements: ReadonlyMap<string, PackageTargetReplacement>;
  worldbookEntries: ResolvedWorldbookEntry[];
  regexes: ResolvedRegexEntry[];
  scripts: ResolvedScriptEntry[];
}>;

type TargetEntry<Kind extends TavernRuntimeKind> = Readonly<{
  pkg: PlanTargetPackage;
  material: VerifiedRelease | undefined;
  packageDisplayName: string;
  entry: PlanTargetPackage['entries'][number] & Readonly<{ kind: Kind }>;
  identity: PlanEntryIdentity;
  sourceKey: string;
  sourceInventoryEntry: LedgerInventoryEntry | undefined;
  signed: VerifiedMaterialEntry | undefined;
}>;

/**
 * What the Tavern Runtime does differently per entry kind when it turns a plan
 * into host writes: which captured entry a source entry is, and which host
 * entry and Ledger inventory entry a target entry becomes.
 */
export type TavernRuntimeEntryKind<Kind extends TavernRuntimeKind> = Readonly<{
  coreOriginal: CoreKindOriginal<BuiltinOf<Kind>>;
  /** The capture scope failures about entries of this kind name. */
  scope: 'worldbook' | 'regexes' | 'character-scripts';
  /** Claims the captured entry the Ledger records for a source entry. */
  ledgerSource(context: SourceMaterialization, source: LedgerSourceEntry<Kind>): void;
  /**
   * Claims the captured entry a release marker proves and returns its Ledger
   * inventory entry. A kind without markers is proven only by a Ledger.
   */
  markerSource?(
    context: SourceMaterialization,
    source: MarkerSourceEntry<Kind>,
  ): LedgerInventoryEntry;
  /** Resolves the host entry a target entry becomes and returns its Ledger inventory entry. */
  target(context: TargetMaterialization, target: TargetEntry<Kind>): LedgerInventoryEntry;
}>;
