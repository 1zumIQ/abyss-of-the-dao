'use client';

import {
  scriptReviewAnalysisViewCodec,
  type ScriptReviewAnalysisView,
} from '@daoyuan/script-review/domain/analysis-view';
import { scriptReviewAnalysisApiPath } from '@daoyuan/script-review/domain/transport';
import { requestWorkshopData } from '@daoyuan/workshop-client/data';

/** Reads one submission's advisory analysis view from the private Review API. */
export async function getScriptReviewAnalysis(submissionId: string): Promise<ScriptReviewAnalysisView> {
  return (await requestWorkshopData(
    scriptReviewAnalysisApiPath(submissionId),
    scriptReviewAnalysisViewCodec.decodedSchema,
  )).data;
}
