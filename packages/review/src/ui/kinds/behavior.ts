import type { ReactElement } from 'react';

import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';
import type { ReviewAddedEntryRawTransport } from '@daoyuan/review/domain';

/**
 * An entry body a kind presents: an addition's submitted body, or the result
 * an in-place replacement's patch makes of its target's original.
 */
type ReviewEntryBody = Readonly<{
  entryId: string;
  type: WorkshopEntryKind;
  content: unknown;
}>;

export type ReviewEntryModalProps = Readonly<{
  raw: ReviewAddedEntryRawTransport;
  submissionId: string;
  /** assetId → review preview dimensions from the asset section summary. */
  assetPreviewById: ReadonlyMap<string, { width: number; height: number }>;
  onClose(): void;
}>;

/**
 * How Review presents one entry kind. Renderers parse the body against the
 * kind's released schema and return null when it does not match, so the
 * caller shows the raw JSON fallback instead. A patched result may also hold
 * the target's published images, which `detail` names without loading them.
 */
export type ReviewEntryKind = Readonly<{
  label: string;
  detail(entry: ReviewEntryBody, submissionId: string): ReactElement | null;
  modal(props: ReviewEntryModalProps): ReactElement | null;
}>;
