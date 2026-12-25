'use client';

import * as Effect from 'effect/Effect';
import { useCallback } from 'react';

import { isWorkshopScriptEntry } from '@daoyuan/domain/entry-content/facts';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { reviewedEntryContent, type ReviewSubmissionSectionQueryV2 } from '@daoyuan/review/domain';
import { useReviewSubmissionEntryReader } from '@daoyuan/review/ui/data/hooks';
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
  const readEntry = useReviewSubmissionEntryReader(submissionId);
  const readScriptSource = useCallback((entryId: string) => runPromise(Effect.map(
    portStep(() => readEntry(entryId)),
    (entry) => {
      // A script replacement's source is its patched result, as Script Review analysed it.
      const content = reviewedEntryContent(entry);
      const source = isWorkshopScriptEntry(entry) && typeof content === 'object' && content !== null && 'content' in content
        ? content.content
        : null;
      return typeof source === 'string' ? source : null;
    },
  )), [readEntry]);
  return (
    <SubmissionData
      analysis={{
        section: <ScriptReviewAnalysisSection analysis={analysis} readScriptSource={readScriptSource} submissionId={submissionId} />,
        viewToken: scriptReviewViewToken(analysis.view),
        refresh: analysis.reload,
      }}
      initialSectionQuery={initialSectionQuery}
      submissionId={submissionId}
    />
  );
}
