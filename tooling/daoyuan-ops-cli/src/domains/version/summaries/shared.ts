import { rm } from 'node:fs/promises';

import type { CatalogVersionsProvision, SummaryMaintenance } from '@daoyuan/app-manifest/provisions';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import type { CapabilityContext, inProvision } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { step } from '../../../kernel/step';

type SummaryContext = CapabilityContext<ReturnType<typeof inProvision<'catalogVersions'>>>;
type SummaryRequest = Omit<Parameters<CatalogVersionsProvision['summaries']>[0], 'stagingRoot'>;

/** Runs one summary pass against a staging catalog build in the run directory, then removes the staging copy. */
export const runSummaries = Effect.fn('ops-cli.version.run-summaries')(function* (request: SummaryRequest, context: SummaryContext, name: string): Effect.fn.Return<SummaryMaintenance, unknown> {
  const stagingRoot = context.artifacts.path('staging-catalog');
  return yield* step(context, name, portStep(() => context.subject.provision.summaries({ ...request, stagingRoot }, provisionContext(context)))).pipe(
    Effect.ensuring(portStep(() => rm(stagingRoot, { recursive: true, force: true })).pipe(Effect.orDie)),
  );
});

/** Counts per action and the records that still need reviewed text. */
export function reportSummaries(result: SummaryMaintenance) {
  const counts: Record<string, number> = {};
  for (const { action } of result.records) counts[action] = (counts[action] ?? 0) + 1;
  const pending = result.records.filter(({ action }) => action === 'pending' || action === 'dry-run').map(({ id }) => id);
  const changed = result.records.filter(({ action }) => ['reused', 'manual', 'generated'].includes(action)).map(({ id }) => id);
  return { series: result.series, path: result.path, records: result.records.length, counts, changed, pending };
}
