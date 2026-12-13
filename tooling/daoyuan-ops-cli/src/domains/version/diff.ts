import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { versionDiffContract } from './contract';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

/** Counts in the envelope; every changed ID and name in the diff artifact. */
export default defineOperation(versionDiffContract, Effect.fn('ops-cli.version.diff')(function* (input, context) {
  const to = input.card === undefined ? { coreVersion: input.to! } : { cardPath: input.card };
  const { summary, diff } = yield* step(context, 'diff-sources', portStep(() => context.subject.provision.diff({ from: input.from, to }, provisionContext(context))));
  const diffPath = yield* awaitPort(context.artifacts.writeJson('source-diff.json', diff));
  return { status: 'passed', diffPath, data: summary };
}));
