'use client';

import type { ScriptReviewPresentationInput } from '@daoyuan/script-review/domain/report-view';

import { ScriptReviewAnalysisReport, ScriptReviewPanelFrame } from './Panel';

/**
 * Presents one submission's script analysis beside the human review: its
 * state, any failure and the formal report. Analysis is advisory, so nothing
 * here gates a decision. Submitted code and model output stay escaped text or
 * safe Markdown, and the panel imports no analysis runtime or credentials; the
 * page supplies the attempt and the report it read and verified.
 */
export function ScriptReviewReportPanel({ input }: Readonly<{ input: ScriptReviewPresentationInput }>) {
  return (
    <ScriptReviewPanelFrame>
      <ScriptReviewAnalysisReport input={input} />
    </ScriptReviewPanelFrame>
  );
}
