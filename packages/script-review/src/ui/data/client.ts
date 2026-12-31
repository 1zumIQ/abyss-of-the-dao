'use client';

import {
  scriptReviewAnalysisViewCodec,
  type ScriptReviewAnalysisView,
} from '@daoyuan/script-review/domain/analysis-view';
import { scriptReviewAnalysisApiPath } from '@daoyuan/script-review/domain/transport';
import { requestWorkshopData } from '@daoyuan/workshop-client/data';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/** Reads one submission's advisory analysis view from the private Review API. */
export function getScriptReviewAnalysis(submissionId: string): Promise<ScriptReviewAnalysisView> {
  return runPromise(Effect.map(
    portStep(() => requestWorkshopData(
      scriptReviewAnalysisApiPath(submissionId),
      scriptReviewAnalysisViewCodec.decodedSchema,
      { subsystem: 'script_review', operation: 'get_script_review_analysis' },
    )),
    (response) => response.data,
  ));
}
