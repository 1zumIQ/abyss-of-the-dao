import { rm } from 'node:fs/promises';

import type { CatalogVersionsProvision, SummaryMaintenance } from '@daoyuan/app-manifest/provisions';
import type { CapabilityContext, inProvision } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';

type SummaryContext = CapabilityContext<ReturnType<typeof inProvision<'catalogVersions'>>>;
type SummaryRequest = Omit<Parameters<CatalogVersionsProvision['summaries']>[0], 'stagingRoot'>;

/** Runs one summary pass against a staging catalog build in the run directory, then removes the staging copy. */
export async function runSummaries(request: SummaryRequest, context: SummaryContext, step: string): Promise<SummaryMaintenance> {
  const stagingRoot = context.artifacts.path('staging-catalog');
  try {
    return await context.steps.run(step, () => context.subject.provision.summaries({ ...request, stagingRoot }, provisionContext(context)));
  } finally {
    await rm(stagingRoot, { recursive: true, force: true });
  }
}

/** Counts per action and the records that still need reviewed text. */
export function reportSummaries(result: SummaryMaintenance) {
  const counts: Record<string, number> = {};
  for (const { action } of result.records) counts[action] = (counts[action] ?? 0) + 1;
  const pending = result.records.filter(({ action }) => action === 'pending' || action === 'dry-run').map(({ id }) => id);
  const changed = result.records.filter(({ action }) => ['reused', 'manual', 'generated'].includes(action)).map(({ id }) => id);
  return { series: result.series, path: result.path, records: result.records.length, counts, changed, pending };
}
