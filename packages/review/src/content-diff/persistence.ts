import 'server-only';

import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';

type ContentDiffBaselineAddress = Readonly<{
  packageRecordId: string;
  baseReleaseId: string;
}>;

export type ContentDiffBaselinePort<Transaction> = Readonly<{
  /** Returns decoded content after persisted snapshot hash and lineage checks. */
  readBaseline: (
    transaction: Transaction,
    address: ContentDiffBaselineAddress,
  ) => Promise<StoredSubmissionContentData | null>;
}>;
