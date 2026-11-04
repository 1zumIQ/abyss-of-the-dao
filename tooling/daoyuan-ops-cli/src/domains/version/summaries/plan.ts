import { defineOperation } from '../../../kernel/operation';
import { versionSummariesPlanContract } from '../contract';
import { reportSummaries, runSummaries } from './shared';

/** Which summaries are unchanged, reusable from another series, or need reviewed text. Writes nothing. */
export default defineOperation(versionSummariesPlanContract, async (input, context) => {
  const result = await runSummaries({ series: input.series, recordIds: input.records ?? [], llm: false, apply: false }, context, 'plan-summaries');
  const artifactPath = await context.artifacts.writeJson('summaries-plan.json', result);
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
});
