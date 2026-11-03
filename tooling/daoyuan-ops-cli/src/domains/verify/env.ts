import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { verifyEnvContract } from './contract';

/** A Worker's runtime environment gate over env files read without mutating `process.env`. */
export default defineOperation(verifyEnvContract, async (_input, context) => {
  // The placement only targets Workers that declare a runtime environment.
  const runtime = await context.subject.worker.runtimeEnvironment!.load();
  const { environment, loadedEnvFiles } = await context.steps.run('load-env-files', () => runtime.load(provisionContext(context)));
  const issues = await context.steps.run('validate', async () => runtime.validate(environment));
  const data = { loadedEnvFiles, issues };
  return issues.length === 0
    ? { status: 'passed', data }
    : {
      status: 'failed',
      reason: `Runtime environment validation failed: ${issues.map(({ variable }) => variable).join(', ')}`,
      data,
    };
});
