import 'server-only';

import type { SubmissionContentDataV2 } from '@/modules/validation/domain';

export type ContentDiffBaselineAddress = Readonly<{
  packageRecordId: string;
  baseReleaseId: string;
}>;

export type ContentDiffBaselinePort<Transaction> = Readonly<{
  /** Returns decoded content after persisted snapshot hash and lineage checks. */
  readBaseline: (
    transaction: Transaction,
    address: ContentDiffBaselineAddress,
  ) => Promise<SubmissionContentDataV2 | null>;
}>;
