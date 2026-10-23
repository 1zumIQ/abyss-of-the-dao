import {
  isWorkshopTavernPlanReleaseExactV1,
  type WorkshopTavernPlanReleaseV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';

export type WorkshopTavernPreservedLedgerRegexInputV1 = Readonly<{
  /** The target release that preserves the entry's current body. */
  release: WorkshopTavernPlanReleaseV1;
  /** The Ledger package with the target's package ID, if there is one. */
  installed: WorkshopTavernPlanReleaseV1 | undefined;
  /** The Regex ID that Ledger package records for the entry, if any. */
  recordedRegexId: string | null;
  /** The ID of the current Regex the target would preserve, if any. */
  currentRegexId: string | null;
}>;

/**
 * Whether preserving an entry's current body keeps the Regex the Ledger
 * records for it. Only the exactly installed release vouches for that ID; a
 * Regex under another ID is a split or foreign Regex and cannot be preserved
 * as the entry.
 */
export function preservesWorkshopTavernLedgerRegexV1(
  input: WorkshopTavernPreservedLedgerRegexInputV1,
): boolean {
  return input.recordedRegexId === null
    || !isWorkshopTavernPlanReleaseExactV1(input.installed, input.release)
    || input.currentRegexId === input.recordedRegexId;
}
