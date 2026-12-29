'use client';

import { isWorkshopScriptEntry } from '@daoyuan/domain/entry-content/facts';
import { reviewedEntryContent, type ReviewSubmissionSectionQueryV2 } from '@daoyuan/review/domain';
import { useReviewSubmissionEntry } from '@daoyuan/review/ui/data/hooks';
import { SubmissionData } from '@daoyuan/review/ui/data/SubmissionData';
import { scriptReviewViewToken } from '@daoyuan/script-review/domain/analysis-view';
import { ScriptReviewAnalysisSection, type ScriptReviewSourceProps } from '@daoyuan/script-review/ui/AnalysisSection';
import { useScriptReviewAnalysis } from '@daoyuan/script-review/ui/data/hooks';

/** Share the modal's frozen raw entry and show replacements as Script Review analysed them. */
function SubmissionScriptSource({ submissionId, entryId, children }: ScriptReviewSourceProps) {
  const { data, error } = useReviewSubmissionEntry(submissionId, entryId, 'analysis');
  if (data === undefined) return children(error === undefined ? undefined : null);
  const content = reviewedEntryContent(data);
  const source = isWorkshopScriptEntry(data) && typeof content === 'object' && content !== null && 'content' in content
    ? content.content
    : null;
  return children(typeof source === 'string' ? source : null);
}

/**
 * Review's submission view with Script Review's advisory analysis in its
 * slot. The decision names the analysis view shown when it was prepared.
 */
export function ReviewSubmissionWithAnalysis({
  initialSectionQuery,
  submissionId,
}: Readonly<{
  initialSectionQuery: ReviewSubmissionSectionQueryV2 | null;
  submissionId: string;
}>) {
  const analysis = useScriptReviewAnalysis(submissionId);
  return (
    <SubmissionData
      analysis={{
        section: <ScriptReviewAnalysisSection analysis={analysis} scriptSource={SubmissionScriptSource} submissionId={submissionId} />,
        viewToken: scriptReviewViewToken(analysis.view),
        refresh: analysis.reload,
      }}
      initialSectionQuery={initialSectionQuery}
      submissionId={submissionId}
    />
  );
}
