import type { LocalPreviewAnalysis } from '@daoyuan/previewer/domain/verdict';

import type { LocalPreviewDiagnosticOverlayViewModelV1 } from './projection-schema';

/** The state whose copy summarizes a check; the UI translates it. */
type LocalPreviewOverlayCopyStateV1 =
  | Exclude<LocalPreviewDiagnosticOverlayViewModelV1['state'], 'checking' | 'no-verdict'>
  | Exclude<LocalPreviewAnalysis['reason'], null>;

/**
 * The overlay keeps the last stable findings while a recheck runs or after one
 * failed, so only a settled analysis speaks through them.
 */
export function localPreviewOverlayCopyStateV1(
  overlay: Pick<LocalPreviewDiagnosticOverlayViewModelV1, 'state'>,
  analysis: LocalPreviewAnalysis,
): LocalPreviewOverlayCopyStateV1 {
  if (analysis.status !== 'verdict') return analysis.reason;
  if (overlay.state === 'conflict' || overlay.state === 'blocked' || overlay.state === 'warning') return overlay.state;
  return 'clear';
}

/** One tone vocabulary for the surfaces that color a verdict: drawer bar, dock badge. */
export type LocalPreviewOverlayToneV1 = 'success' | 'warning' | 'danger' | 'neutral';

/**
 * The tone that belongs to the summary copy, so a recheck (which still shows the last stable findings) reads
 * neutral beside its "checking" description instead of claiming their old severity.
 */
export function localPreviewOverlayToneV1(
  overlay: Pick<LocalPreviewDiagnosticOverlayViewModelV1, 'state'>,
  analysis: LocalPreviewAnalysis,
): LocalPreviewOverlayToneV1 {
  const state = localPreviewOverlayCopyStateV1(overlay, analysis);
  if (state === 'clear') return 'success';
  if (state === 'blocked' || state === 'conflict') return 'danger';
  if (state === 'warning') return 'warning';
  return 'neutral';
}
