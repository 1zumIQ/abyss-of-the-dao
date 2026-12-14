import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { verifyEnvContract } from './contract';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

/** A Worker's runtime environment gate over env files read without mutating `process.env`. */
export default defineOperation(verifyEnvContract, Effect.fn('ops-cli.verify.env')(function* (_input, context) {
  // The placement only targets Workers that declare a runtime environment.
  const runtime = yield* awaitPort(context.subject.worker.runtimeEnvironment!.load());
  const { environment, loadedEnvFiles } = yield* step(context, 'load-env-files', portStep(() => runtime.load(provisionContext(context))));
  const issues = yield* step(context, 'validate', Effect.gen(function* () {
  return runtime.validate(environment);
}));
  const data = { loadedEnvFiles, issues };
  return issues.length === 0
    ? { status: 'passed', data }
    : {
      status: 'failed',
      reason: `Runtime environment validation failed: ${issues.map(({ variable }) => variable).join(', ')}`,
      data,
    };
}));
