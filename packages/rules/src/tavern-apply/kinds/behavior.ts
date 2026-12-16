import type {
  WorkshopDymodRegexEntryV1,
  WorkshopDymodWorldbookEntryV1,
} from '@daoyuan/domain/dymod/contracts';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';
import type {
  WorkshopTavernObservedRegexV1,
  WorkshopTavernObservedWorldbookEntryV2,
  WorkshopTavernPlanReleaseV1,
} from '@daoyuan/domain/tavern';

/** The signed package fields a managed entry marker carries. */
export type WorkshopTavernSignedMarkerPackageV1 = Readonly<{
  displayName: string;
  type: WorkshopPackageType;
}>;

/** One signed release entry, as both sides read it from signed material. */
export type WorkshopTavernSignedMarkerEntryV1 =
  | Readonly<{ kind: 'regex'; content: WorkshopDymodRegexEntryV1 }>
  | Readonly<{
    kind: WorkshopEntityEntryKind;
    content: Readonly<{ worldbook: WorkshopDymodWorldbookEntryV1 }>;
  }>;

export type WorkshopTavernMarkerSourceInputV1<
  Regex extends WorkshopTavernObservedRegexV1,
  WorldbookEntry extends WorkshopTavernObservedWorldbookEntryV2,
> = Readonly<{
  release: WorkshopTavernPlanReleaseV1;
  package: WorkshopTavernSignedMarkerPackageV1;
  entryId: string;
  signed: WorkshopTavernSignedMarkerEntryV1;
  /** Missing markers return undefined, ambiguous markers return null. */
  regexByMarker: (marker: string) => Regex | null | undefined;
  worldbookByMarker: (marker: string) => WorldbookEntry | null | undefined;
}>;

/** Why no captured entry is the signed marker source; each side maps it. */
export type WorkshopTavernMarkerSourceRejectionV1 =
  | 'marker-source-absent'
  | 'marker-source-ambiguous'
  | 'marker-source-not-signed';

export type WorkshopTavernMarkerSourceResultV1<
  Regex extends WorkshopTavernObservedRegexV1,
  WorldbookEntry extends WorkshopTavernObservedWorldbookEntryV2,
> =
  | Readonly<{ status: 'exact'; kind: 'regex'; regex: Regex }>
  | Readonly<{ status: 'exact'; kind: 'worldbook'; entry: WorldbookEntry }>
  | Readonly<{
    status: 'rejected';
    reason: WorkshopTavernMarkerSourceRejectionV1;
  }>;

export function markerSourceRejected(reason: WorkshopTavernMarkerSourceRejectionV1) {
  return Object.freeze({ status: 'rejected', reason } as const);
}

export type SignedMarkerKind = WorkshopTavernSignedMarkerEntryV1['kind'];
type SignedMarkerEntry<Kind extends SignedMarkerKind> = Kind extends 'regex'
  ? Extract<WorkshopTavernSignedMarkerEntryV1, Readonly<{ kind: 'regex' }>>
  : Extract<WorkshopTavernSignedMarkerEntryV1, Readonly<{ kind: WorkshopEntityEntryKind }>>;

/** What a Tavern apply rule does differently per signed marker entry kind. */
export type RulesTavernApplyKind<Kind extends SignedMarkerKind> = Readonly<{
  /** Resolves the one captured entry under the exact marker that equals the signed entry. */
  markerSource<
    Regex extends WorkshopTavernObservedRegexV1,
    WorldbookEntry extends WorkshopTavernObservedWorldbookEntryV2,
  >(
    input: WorkshopTavernMarkerSourceInputV1<Regex, WorldbookEntry>
      & Readonly<{ signed: SignedMarkerEntry<Kind> }>,
    marker: string,
  ): WorkshopTavernMarkerSourceResultV1<Regex, WorldbookEntry>;
}>;
