import {
  formatWorkshopManagedEntryMarkerV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernObservedWorldbookEntryV2,
  type WorkshopTavernPlanReleaseV1,
  workshopMarkerArtifactPrefix,
} from '@daoyuan/domain/tavern';

import { rulesTavernApplyKind } from './kinds';
import type {
  WorkshopTavernMarkerSourceInputV1,
  WorkshopTavernMarkerSourceResultV1,
  WorkshopTavernSignedMarkerPackageV1,
} from './kinds/behavior';

export type {
  WorkshopTavernMarkerSourceInputV1,
  WorkshopTavernMarkerSourceRejectionV1,
  WorkshopTavernMarkerSourceResultV1,
  WorkshopTavernSignedMarkerEntryV1,
  WorkshopTavernSignedMarkerPackageV1,
} from './kinds/behavior';
export { matchesWorkshopTavernSignedMarkerRegexV1 } from './kinds/regex';
export { matchesWorkshopTavernSignedMarkerWorldbookEntryV1 } from './kinds/worldbook';

/** Build an index only when a captured collection needs marker recovery. */
function markerLookup<T>(entries: readonly T[], name: (entry: T) => string) {
  let index: Map<string, T | null> | undefined;
  return (marker: string) => {
    if (!index) {
      index = new Map();
      for (const entry of entries) {
        const key = name(entry);
        index.set(key, index.has(key) ? null : entry);
      }
    }
    return index.get(marker);
  };
}

export function indexWorkshopTavernMarkers<
  Regex extends WorkshopTavernObservedRegexV1,
  WorldbookEntry extends WorkshopTavernObservedWorldbookEntryV2,
>(regexes: readonly Regex[], worldbooks: readonly WorldbookEntry[]) {
  return {
    regexByMarker: markerLookup(regexes, (entry) => entry.scriptName),
    worldbookByMarker: markerLookup(worldbooks, (entry) => entry.name),
  };
}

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
    artifactSha256Prefix: workshopMarkerArtifactPrefix(release.artifactSha256),
    entryId,
  });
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
  return rulesTavernApplyKind(input.signed.kind).markerSource(input, marker);
}
