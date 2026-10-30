'use client';

import type { ReviewSubmissionSectionQueryV2 } from '@daoyuan/review/domain';
import { SubmissionData } from '@daoyuan/review/ui/data/SubmissionData';
import { scriptReviewViewToken } from '@daoyuan/script-review/domain/analysis-view';
import { ScriptReviewAnalysisSection } from '@daoyuan/script-review/ui/AnalysisSection';
import { useScriptReviewAnalysis } from '@daoyuan/script-review/ui/data/hooks';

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
        section: <ScriptReviewAnalysisSection analysis={analysis} submissionId={submissionId} />,
        viewToken: scriptReviewViewToken(analysis.view),
        refresh: analysis.reload,
      }}
      initialSectionQuery={initialSectionQuery}
      submissionId={submissionId}
    />
  );
}
