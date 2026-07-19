import 'server-only';

import type { SubmissionContentDataV1 } from '@/modules/validation/domain';

export type ContentDiffBaselineAddress = Readonly<{
  packageRecordId: string;
  baseReleaseId: string;
}>;

export type ContentDiffBaselinePort<Transaction> = Readonly<{
  readBaseline: (
    transaction: Transaction,
    address: ContentDiffBaselineAddress,
  ) => Promise<SubmissionContentDataV1 | null>;
}>;
