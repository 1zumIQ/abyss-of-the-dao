import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { versionInspectContract } from './contract';
import { compactInspection } from './shared';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

/** Reads the card strictly as data; the full chunk-level report is a run artifact. */
export default defineOperation(versionInspectContract, Effect.fn('ops-cli.version.inspect')(function* (input, context) {
  const inspection = yield* step(context, 'inspect-card', portStep(() => context.subject.provision.inspectCard(input.card, provisionContext(context))));
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('inspection.json', inspection.report));
  const data = compactInspection(inspection);
  if (inspection.problems.length > 0) {
    return { status: 'failed', reason: `The card cannot be used as an exact source: ${inspection.problems.join('; ')}`, artifactPath, data };
  }
  return { status: 'passed', artifactPath, data };
}));
