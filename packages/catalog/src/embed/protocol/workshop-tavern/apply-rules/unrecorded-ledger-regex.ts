import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';

import type { WorkshopDymodRegexEntryV1 } from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';
import { projectWorkshopDymodRegexToTavernV2 } from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';
import {
  formatWorkshopManagedEntryMarkerV1,
  isWorkshopTavernPlanReleaseExactV1,
  workshopTavernObservedRegexSchemaV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernPlanReleaseV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';

/** The signed release material a stand-in Regex must match. */
export type WorkshopTavernSignedRegexEvidenceV1 = Readonly<{
  release: WorkshopTavernPlanReleaseV1;
  package: Readonly<{ displayName: string; type: 'dlc' | 'mod' }>;
  /** The signed entry with the Ledger entry's ID, if the release has one. */
  entry:
    | Readonly<{ kind: 'regex'; content: WorkshopDymodRegexEntryV1 }>
    | Readonly<{ kind: 'worldbook' | 'character' }>
    | undefined;
}>;

export type WorkshopTavernUnrecordedLedgerRegexInputV1 = Readonly<{
  /** The installed release the Ledger records. */
  release: WorkshopTavernPlanReleaseV1;
  entryId: string;
  /** The Regex ID the Ledger records for the entry. */
  recordedRegexId: string;
  /** Answers whether any Ledger entry records a Regex ID. */
  ledgerRegexIds: Readonly<{ has(regexId: string): boolean }>;
  /** Every captured character Regex. */
  observedRegexes: readonly WorkshopTavernObservedRegexV1[];
  /** Null when no signed material for the release is available. */
  signed: WorkshopTavernSignedRegexEvidenceV1 | null;
}>;

/** Why no Regex may stand in; each side maps it to its own failure. */
export type WorkshopTavernUnrecordedLedgerRegexRejectionV1 =
  | 'signed-evidence-unavailable'
  | 'signed-release-mismatch'
  | 'signed-regex-unavailable'
  | 'marker-regex-absent'
  | 'marker-regex-ambiguous'
  | 'marker-regex-owned'
  | 'marker-regex-not-signed';

export type WorkshopTavernUnrecordedLedgerRegexResultV1 =
  | Readonly<{ status: 'recorded-present' }>
  | Readonly<{ status: 'stand-in'; regex: WorkshopTavernObservedRegexV1 }>
  | Readonly<{
    status: 'rejected';
    reason: WorkshopTavernUnrecordedLedgerRegexRejectionV1;
  }>;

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

function rejected(
  reason: WorkshopTavernUnrecordedLedgerRegexRejectionV1,
): WorkshopTavernUnrecordedLedgerRegexResultV1 {
  return Object.freeze({ status: 'rejected', reason });
}

/**
 * Regex writes precede the Ledger write, so an interrupted apply can leave a
 * Ledger entry's recorded Regex absent while a replacement carries the entry's
 * exact marker under another ID. Like any orphan marker Regex, it stands in
 * for the entry only when it is unique, unowned and exactly signed.
 */
export function resolveWorkshopTavernUnrecordedLedgerRegexV1(
  input: WorkshopTavernUnrecordedLedgerRegexInputV1,
): WorkshopTavernUnrecordedLedgerRegexResultV1 {
  if (input.observedRegexes.some(({ id }) => id === input.recordedRegexId)) {
    return Object.freeze({ status: 'recorded-present' });
  }
  const { signed } = input;
  if (signed === null) return rejected('signed-evidence-unavailable');
  if (!isWorkshopTavernPlanReleaseExactV1(signed.release, input.release)) {
    return rejected('signed-release-mismatch');
  }
  if (signed.entry?.kind !== 'regex') return rejected('signed-regex-unavailable');
  const marker = formatWorkshopManagedEntryMarkerV1({
    title: signed.package.displayName,
    packageType: signed.package.type,
    packageId: input.release.packageId,
    version: input.release.version,
    artifactSha256Prefix: input.release.artifactSha256.slice(0, 16),
    entryId: input.entryId,
  });
  const matches = input.observedRegexes.filter(
    ({ scriptName }) => scriptName === marker,
  );
  if (matches.length === 0) return rejected('marker-regex-absent');
  if (matches.length > 1) return rejected('marker-regex-ambiguous');
  const candidate = matches[0]!;
  if (input.ledgerRegexIds.has(candidate.id)) return rejected('marker-regex-owned');
  return matchesWorkshopTavernSignedMarkerRegexV1(candidate, marker, signed.entry.content)
    ? Object.freeze({ status: 'stand-in', regex: candidate })
    : rejected('marker-regex-not-signed');
}
