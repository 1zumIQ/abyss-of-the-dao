import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { versionValidateContract } from './contract';
import { summarizeChecks } from './shared';

/** Gates this command does not run; they keep their own owners and the shared verification slot. */
const WIDER_GATES = [
  'pnpm check:affected',
  'daoyuan verify local',
  'pnpm build:script (published term indexes, when the series is published)',
] as const;

export default defineOperation(versionValidateContract, async (input, context) => {
  const checks = await context.steps.run('validate', () => context.subject.provision.validate(
    input.version ? { coreVersion: input.version } : {},
    provisionContext(context),
  ));
  const artifactPath = await context.artifacts.writeJson('validation.json', checks);
  const data = { ...summarizeChecks(checks), requiredGates: WIDER_GATES };
  if (data.failed.length > 0) {
    return { status: 'failed', reason: data.failed.map(({ name, detail }) => `${name}: ${detail}`).join('; '), artifactPath, data };
  }
  return { status: 'passed', artifactPath, data };
});
