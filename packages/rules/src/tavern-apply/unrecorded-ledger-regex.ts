import type { WorkshopDymodRegexEntryV1 } from '@daoyuan/domain/dymod/contracts';
import {
  isWorkshopTavernPlanReleaseExactV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernPlanReleaseV1,
} from '@daoyuan/domain/tavern';

import {
  formatWorkshopTavernSignedEntryMarkerV1,
  matchesWorkshopTavernSignedMarkerRegexV1,
  type WorkshopTavernSignedMarkerPackageV1,
} from './marker-source';
import { signedRegexEntry, type SignedNonRegexEntry } from './kinds/regex';

/** The signed release material a stand-in Regex must match. */
export type WorkshopTavernSignedRegexEvidenceV1 = Readonly<{
  release: WorkshopTavernPlanReleaseV1;
  package: WorkshopTavernSignedMarkerPackageV1;
  /** The signed entry with the Ledger entry's ID, if the release has one. */
  entry:
    | Readonly<{ kind: 'regex'; content: WorkshopDymodRegexEntryV1 }>
    | SignedNonRegexEntry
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
  observedRegexIds: Readonly<{ has(regexId: string): boolean }>;
  /** An ambiguous marker maps to null. A missing one maps to undefined. */
  regexByMarker(marker: string): WorkshopTavernObservedRegexV1 | null | undefined;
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
  if (input.observedRegexIds.has(input.recordedRegexId)) {
    return Object.freeze({ status: 'recorded-present' });
  }
  const { signed } = input;
  if (signed === null) return rejected('signed-evidence-unavailable');
  if (!isWorkshopTavernPlanReleaseExactV1(signed.release, input.release)) {
    return rejected('signed-release-mismatch');
  }
  const signedRegex = signedRegexEntry(signed.entry);
  if (signedRegex === undefined) return rejected('signed-regex-unavailable');
  const marker = formatWorkshopTavernSignedEntryMarkerV1(
    input.release,
    signed.package,
    input.entryId,
  );
  const candidate = input.regexByMarker(marker);
  if (candidate === undefined) return rejected('marker-regex-absent');
  if (candidate === null) return rejected('marker-regex-ambiguous');
  if (input.ledgerRegexIds.has(candidate.id)) return rejected('marker-regex-owned');
  return matchesWorkshopTavernSignedMarkerRegexV1(candidate, marker, signedRegex.content)
    ? Object.freeze({ status: 'stand-in', regex: candidate })
    : rejected('marker-regex-not-signed');
}
