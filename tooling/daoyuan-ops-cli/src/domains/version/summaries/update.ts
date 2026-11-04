import { defineOperation } from '../../../kernel/operation';
import { versionSummariesUpdateContract } from '../contract';
import { reportSummaries, runSummaries } from './shared';

/**
 * Reuses unchanged reviewed records, applies reviewed edits and, only with
 * `--llm`, asks the configured provider for the rest. Records left without
 * reviewed text are reported as pending; locked and unrelated records keep
 * their bytes.
 */
export default defineOperation(versionSummariesUpdateContract, async (input, context) => {
  const result = await runSummaries({
    series: input.series,
    recordIds: input.records ?? [],
    ...(input.reviewed ? { reviewedPath: input.reviewed } : {}),
    llm: input.llm,
    apply: input.apply,
  }, context, input.apply ? 'update-summaries' : 'plan-summaries');
  const artifactPath = await context.artifacts.writeJson('summaries.json', result);
  const data = reportSummaries(result);
  return {
    status: 'passed',
    artifactPath,
    data: {
      applied: input.apply && result.written,
      ...data,
      ...(data.pending.length > 0
        ? { next: `Write reviewed summaries for the pending records, then daoyuan version summaries update --series ${input.series} --reviewed <file> --apply` }
        : {}),
    },
  };
});
