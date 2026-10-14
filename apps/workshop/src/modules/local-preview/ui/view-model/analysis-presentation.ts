import type { LocalPreviewNoVerdictReason } from '@/modules/local-preview/domain';

import {
  localPreviewNoVerdictPresentationV1,
  presentation,
  type LocalPreviewNoVerdictPresentationV1,
} from './no-verdict-presentation';

/**
 * Every analysis state the Preview UI can surface: the domain no-verdict
 * reasons plus the session-only reasons the worker view state adds on top
 * of verdicts.
 */
export type LocalPreviewAnalysisReason =
  | LocalPreviewNoVerdictReason
  | 'initializing'
  | 'check-incomplete'
  | 'ended-reload-required';

export type LocalPreviewAnalysisPresentationV1 =
  LocalPreviewNoVerdictPresentationV1;

/**
 * Single copy source for analysis states, composed from the no-verdict map.
 * The overlay, panel status, and action-error banner all read from here so
 * the same state never drifts across surfaces.
 */
export const localPreviewAnalysisPresentationV1 = Object.freeze({
  ...localPreviewNoVerdictPresentationV1,
  initializing: presentation("Preparing", "Preparing preview."),
  'check-incomplete': presentation("Checks incomplete", "Some content failed to load. Retry."),
  'ended-reload-required': presentation("Preview ended", "Refresh the page and select the character card again."),
}) satisfies Readonly<Record<
  LocalPreviewAnalysisReason,
  LocalPreviewAnalysisPresentationV1
>>;
