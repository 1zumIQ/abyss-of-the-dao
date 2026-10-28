import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';

import type { WorkshopDymodRegexEntryV1 } from '@daoyuan/domain/dymod/contracts';
import { projectWorkshopDymodRegexToTavernV2 } from '@daoyuan/rules/tavern-projection';
import {
  workshopTavernObservedRegexSchemaV1,
  type WorkshopTavernObservedRegexV1,
} from '@daoyuan/domain/tavern';

import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';

import { markerSourceRejected, type RulesTavernApplyKind } from './behavior';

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

export const regexTavernApplyKind: RulesTavernApplyKind<'regex'> = {
  markerSource(input, marker) {
    const matches = input.observedRegexes.filter(
      ({ scriptName }) => scriptName === marker,
    );
    if (matches.length === 0) return markerSourceRejected('marker-source-absent');
    if (matches.length > 1) return markerSourceRejected('marker-source-ambiguous');
    const regex = matches[0]!;
    return matchesWorkshopTavernSignedMarkerRegexV1(regex, marker, input.signed.content)
      ? Object.freeze({ status: 'exact', kind: 'regex', regex })
      : markerSourceRejected('marker-source-not-signed');
  },
};

/** A signed entry of any other kind; Regex identity evidence reads only its kind. */
export type SignedNonRegexEntry = Readonly<{ kind: Exclude<WorkshopEntryKind, 'regex'> }>;

/**
 * The entry when it is a Regex. Regex identity evidence, such as a stand-in
 * for an unrecorded Ledger Regex, reads only signed Regex bodies.
 */
export function signedRegexEntry<Entry extends Readonly<{ kind: string }>>(
  entry: Entry | undefined,
): Extract<Entry, Readonly<{ kind: 'regex' }>> | undefined {
  return entry?.kind === 'regex' ? entry as Extract<Entry, Readonly<{ kind: 'regex' }>> : undefined;
}
