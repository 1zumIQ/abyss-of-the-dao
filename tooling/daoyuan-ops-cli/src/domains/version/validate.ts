import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { versionValidateContract } from './contract';
import { summarizeChecks } from './shared';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

/** Gates this command does not run; they keep their own owners and the shared verification slot. */
const WIDER_GATES = [
  'pnpm check:affected',
  'daoyuan verify local',
  'pnpm build:script (published term indexes, when the series is published)',
] as const;

export default defineOperation(versionValidateContract, Effect.fn('ops-cli.version.validate')(function* (input, context) {
  const checks = yield* step(context, 'validate', portStep(() => context.subject.provision.validate(
    input.version ? { coreVersion: input.version } : {},
    provisionContext(context),
  )));
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('validation.json', checks));
  const data = { ...summarizeChecks(checks), requiredGates: WIDER_GATES };
  if (data.failed.length > 0) {
    return { status: 'failed', reason: data.failed.map(({ name, detail }) => `${name}: ${detail}`).join('; '), artifactPath, data };
  }
  return { status: 'passed', artifactPath, data };
}));
