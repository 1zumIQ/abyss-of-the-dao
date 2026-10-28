import type { ReactElement } from 'react';

import type { ReviewSubmissionEntryRawTransport } from '@daoyuan/review/domain';

export type ReviewEntryModalProps = Readonly<{
  raw: ReviewSubmissionEntryRawTransport;
  submissionId: string;
  /** assetId → review preview dimensions from the asset section summary. */
  assetPreviewById: ReadonlyMap<string, { width: number; height: number }>;
  onClose(): void;
}>;

/**
 * How Review presents one entry kind. Renderers parse the submitted body
 * against the kind's released schema and return null when it does not match,
 * so the caller shows the raw JSON fallback instead.
 */
export type ReviewEntryKind = Readonly<{
  label: string;
  detail(entry: ReviewSubmissionEntryRawTransport, submissionId: string): ReactElement | null;
  modal(props: ReviewEntryModalProps): ReactElement | null;
}>;
