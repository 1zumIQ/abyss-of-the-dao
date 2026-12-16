import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';

import type { WorkshopDymodWorldbookEntryV1 } from '@daoyuan/domain/dymod/contracts';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';
import {
  projectWorkshopDymodWorldbookToLegacyTavernV1Observation,
  projectWorkshopDymodWorldbookToTavernV2,
} from '@daoyuan/rules/tavern-projection';
import type { WorkshopTavernObservedWorldbookEntryV2 } from '@daoyuan/domain/tavern';

import { markerSourceRejected, type RulesTavernApplyKind } from './behavior';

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

/** Worldbook and Character entries are both written as one managed Worldbook entry. */
export const worldbookTavernApplyKind: RulesTavernApplyKind<WorkshopEntityEntryKind> = {
  markerSource(input, marker) {
    const entry = input.worldbookByMarker(marker);
    if (entry === undefined) return markerSourceRejected('marker-source-absent');
    if (entry === null) return markerSourceRejected('marker-source-ambiguous');
    return matchesWorkshopTavernSignedMarkerWorldbookEntryV1(
      entry,
      marker,
      input.signed.content.worldbook,
    )
      ? Object.freeze({ status: 'exact', kind: 'worldbook', entry })
      : markerSourceRejected('marker-source-not-signed');
  },
};
