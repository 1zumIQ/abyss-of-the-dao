import { defineOperation } from '../../../kernel/operation';
import { versionSummariesPlanContract } from '../contract';
import { reportSummaries, runSummaries } from './shared';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

/** Which summaries are unchanged, reusable from another series, or need reviewed text. Writes nothing. */
export default defineOperation(versionSummariesPlanContract, Effect.fn('ops-cli.version.summaries.plan')(function* (input, context) {
  const result = yield* runSummaries({ series: input.series, recordIds: input.records ?? [], llm: false, apply: false }, context, 'plan-summaries');
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('summaries-plan.json', result));
  const data = reportSummaries(result);
  return {
    status: 'passed',
    artifactPath,
    data: {
      ...data,
      ...(data.pending.length > 0 || data.changed.length > 0
        ? { next: `daoyuan version summaries update --series ${input.series} [--reviewed <file>] --apply` }
        : {}),
    },
  };
}));
