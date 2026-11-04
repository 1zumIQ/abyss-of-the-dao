import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { versionInspectContract } from './contract';
import { compactInspection } from './shared';

/** Reads the card strictly as data; the full chunk-level report is a run artifact. */
export default defineOperation(versionInspectContract, async (input, context) => {
  const inspection = await context.steps.run('inspect-card', () => context.subject.provision.inspectCard(input.card, provisionContext(context)));
  const artifactPath = await context.artifacts.writeJson('inspection.json', inspection.report);
  const data = compactInspection(inspection);
  if (inspection.problems.length > 0) {
    return { status: 'failed', reason: `The card cannot be used as an exact source: ${inspection.problems.join('; ')}`, artifactPath, data };
  }
  return { status: 'passed', artifactPath, data };
});
