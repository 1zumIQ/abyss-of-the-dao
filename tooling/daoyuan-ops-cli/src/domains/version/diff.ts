import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { versionDiffContract } from './contract';

/** Counts in the envelope; every changed ID and name in the diff artifact. */
export default defineOperation(versionDiffContract, async (input, context) => {
  const to = input.card === undefined ? { coreVersion: input.to! } : { cardPath: input.card };
  const { summary, diff } = await context.steps.run('diff-sources', () => context.subject.provision.diff({ from: input.from, to }, provisionContext(context)));
  const diffPath = await context.artifacts.writeJson('source-diff.json', diff);
  return { status: 'passed', diffPath, data: summary };
});
