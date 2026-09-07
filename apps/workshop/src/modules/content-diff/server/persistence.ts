import 'server-only';

import type { SubmissionContentDataV2 } from '@/modules/validation/domain';

export type ContentDiffBaselineAddress = Readonly<{
  packageRecordId: string;
  baseReleaseId: string;
}>;

export type ContentDiffBaselinePort<Transaction> = Readonly<{
  readBaseline: (
    transaction: Transaction,
    address: ContentDiffBaselineAddress,
  ) => Promise<SubmissionContentDataV2 | null>;
}>;
