import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';

import type {
  WorkshopDymodRegexEntryV1,
  WorkshopDymodWorldbookEntryV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';
import {
  projectWorkshopDymodRegexToTavernV2,
  projectWorkshopDymodWorldbookToLegacyTavernV1Observation,
  projectWorkshopDymodWorldbookToTavernV2,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';
import {
  formatWorkshopManagedEntryMarkerV1,
  workshopTavernObservedRegexSchemaV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernObservedWorldbookEntryV2,
  type WorkshopTavernPlanReleaseV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';

/** The signed package fields a managed entry marker carries. */
export type WorkshopTavernSignedMarkerPackageV1 = Readonly<{
  displayName: string;
  type: 'dlc' | 'mod';
}>;

/** One signed release entry, as both sides read it from signed material. */
export type WorkshopTavernSignedMarkerEntryV1 =
  | Readonly<{ kind: 'regex'; content: WorkshopDymodRegexEntryV1 }>
  | Readonly<{
    kind: 'worldbook' | 'character';
    content: Readonly<{ worldbook: WorkshopDymodWorldbookEntryV1 }>;
  }>;

/** The exact marker a release writes on one of its entries. */
export function formatWorkshopTavernSignedEntryMarkerV1(
  release: WorkshopTavernPlanReleaseV1,
  signedPackage: WorkshopTavernSignedMarkerPackageV1,
  entryId: string,
): string {
  return formatWorkshopManagedEntryMarkerV1({
    title: signedPackage.displayName,
    packageType: signedPackage.type,
    packageId: release.packageId,
    version: release.version,
    artifactSha256Prefix: release.artifactSha256.slice(0, 16),
    entryId,
  });
}

/**
 * Whether a captured Regex is exactly the signed Regex written under a
 * marker: same name, signed body, with its own ID and switch.
 */
export function matchesWorkshopTavernSignedMarkerRegexV1(
  candidate: WorkshopTavernObservedRegexV1,
  marker: string,
  signed: WorkshopDymodRegexEntryV1,
): boolean {
  return canonicalJsonEquals(
    candidate,
    workshopTavernObservedRegexSchemaV1.parse({
      ...projectWorkshopDymodRegexToTavernV2(
        signed,
        marker,
        candidate.id,
        candidate.enabled,
      ),
    }),
  );
}

/**
 * Whether a captured Worldbook entry is exactly the signed entry written
 * under a marker, in the current projection or the one older writers left
 * for a legacy signed source, with its own UID and switch.
 */
export function matchesWorkshopTavernSignedMarkerWorldbookEntryV1(
  candidate: WorkshopTavernObservedWorldbookEntryV2,
  marker: string,
  signed: WorkshopDymodWorldbookEntryV1,
): boolean {
  if (canonicalJsonEquals(candidate, {
    ...projectWorkshopDymodWorldbookToTavernV2(signed, marker, candidate.enabled),
    uid: candidate.uid,
  })) {
    return true;
  }
  const legacy = projectWorkshopDymodWorldbookToLegacyTavernV1Observation(
    signed,
    marker,
    candidate.enabled,
  );
  return legacy !== null
    && canonicalJsonEquals(candidate, { ...legacy, uid: candidate.uid });
}

export type WorkshopTavernMarkerSourceInputV1<
  Regex extends WorkshopTavernObservedRegexV1,
  WorldbookEntry extends WorkshopTavernObservedWorldbookEntryV2,
> = Readonly<{
  release: WorkshopTavernPlanReleaseV1;
  package: WorkshopTavernSignedMarkerPackageV1;
  entryId: string;
  signed: WorkshopTavernSignedMarkerEntryV1;
  /** Every captured character Regex. */
  observedRegexes: readonly Regex[];
  /** Every captured entry of the managed Worldbook. */
  observedWorldbookEntries: readonly WorldbookEntry[];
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

function rejected(reason: WorkshopTavernMarkerSourceRejectionV1) {
  return Object.freeze({ status: 'rejected', reason } as const);
}

/**
 * A release the Ledger does not record is only proven by its marker entries,
 * so each signed entry needs exactly one captured entry under its exact
 * marker, and that entry must equal the signed content apart from its switch.
 */
export function resolveWorkshopTavernMarkerSourceEntryV1<
  Regex extends WorkshopTavernObservedRegexV1,
  WorldbookEntry extends WorkshopTavernObservedWorldbookEntryV2,
>(
  input: WorkshopTavernMarkerSourceInputV1<Regex, WorldbookEntry>,
): WorkshopTavernMarkerSourceResultV1<Regex, WorldbookEntry> {
  const marker = formatWorkshopTavernSignedEntryMarkerV1(
    input.release,
    input.package,
    input.entryId,
  );
  const { signed } = input;
  if (signed.kind === 'regex') {
    const matches = input.observedRegexes.filter(
      ({ scriptName }) => scriptName === marker,
    );
    if (matches.length === 0) return rejected('marker-source-absent');
    if (matches.length > 1) return rejected('marker-source-ambiguous');
    const regex = matches[0]!;
    return matchesWorkshopTavernSignedMarkerRegexV1(regex, marker, signed.content)
      ? Object.freeze({ status: 'exact', kind: 'regex', regex })
      : rejected('marker-source-not-signed');
  }
  const matches = input.observedWorldbookEntries.filter(
    ({ name }) => name === marker,
  );
  if (matches.length === 0) return rejected('marker-source-absent');
  if (matches.length > 1) return rejected('marker-source-ambiguous');
  const entry = matches[0]!;
  return matchesWorkshopTavernSignedMarkerWorldbookEntryV1(
    entry,
    marker,
    signed.content.worldbook,
  )
    ? Object.freeze({ status: 'exact', kind: 'worldbook', entry })
    : rejected('marker-source-not-signed');
}
