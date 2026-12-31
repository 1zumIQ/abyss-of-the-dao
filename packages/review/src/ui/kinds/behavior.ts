import type { ReactElement } from 'react';

import type { PreviewFrameProps } from '@daoyuan/release-presentation/ui/client/entry-preview/EntryModalFrame';
import type { ReviewAddedEntryRawTransport } from '@daoyuan/review/domain';

export type ReviewEntryModalProps = Readonly<{
  /** The frame every preview shares, with this page's links. */
  frame: PreviewFrameProps;
  raw: ReviewAddedEntryRawTransport;
  submissionId: string;
  /** assetId → review preview dimensions from the asset section summary. */
  assetPreviewById: ReadonlyMap<string, { width: number; height: number }>;
}>;

/**
 * How Review presents one entry kind. Both read the content by the kind's
 * schema and return null when it does not match.
 */
export type ReviewEntryKind = Readonly<{
  /**
   * What a replacement's patch makes of its target, inside the preview of the replacement. It may hold the
   * target's published images, which are named without loading them.
   */
  patched(content: unknown, entryId: string, submissionId: string): ReactElement | null;
  /** The preview of an addition. */
  modal(props: ReviewEntryModalProps): ReactElement | null;
}>;
