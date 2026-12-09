import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../kernel/operation';
import { acceptanceResourceContract } from './contract';
import { resourceKey, updateAcceptance } from './store';

/**
 * Records ownership explicitly. Nothing is ever owned by name matching or a
 * scan: only resources recorded here, and not `shared`, are cleanup candidates.
 */
export default defineOperation(acceptanceResourceContract, async (input, context) => {
  const locator = Object.fromEntries((input.locator ?? []).map((entry) => {
    const index = entry.indexOf('=');
    return [entry.slice(0, index), entry.slice(index + 1)];
  }));
  const record = await context.steps.run('write-record', () => updateAcceptance(context.repositoryRoot, context.environment, input.acceptance, (current) => {
    if (!current) throw failed(`No acceptance record ${input.acceptance}; start it with daoyuan acceptance start`);
    const key = resourceKey({ kind: input.kind, id: input.resourceId });
    const existing = current.resources.find((resource) => resourceKey(resource) === key);
    const next = {
      kind: input.kind,
      id: input.resourceId,
      target: input.target,
      disposition: input.disposition,
      locator: { ...existing?.locator, ...locator },
      ...(input.note ? { note: input.note } : existing?.note ? { note: existing.note } : {}),
      recordedAt: existing?.recordedAt ?? new Date().toISOString(),
      ...(existing?.cleanup ? { cleanup: existing.cleanup } : {}),
    };
    return { ...current, resources: [...current.resources.filter((resource) => resourceKey(resource) !== key), next] };
  }, context));
  return { status: 'passed', data: { acceptance: record.id, resource: resourceKey({ kind: input.kind, id: input.resourceId }), disposition: input.disposition, resources: record.resources.length } };
});
