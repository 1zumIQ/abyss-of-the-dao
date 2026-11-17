import { failed } from '@daoyuan/cli/operation';

import type { ReleaseContext } from '@daoyuan/app-manifest/provisions';
import { defineOperation, type CapabilityContext } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { scriptsReleaseContract } from './contract';

/** The release reports its own steps through the operation's step recorder. */
function releaseContext(context: CapabilityContext): ReleaseContext {
  return { ...provisionContext(context), runStep: (name, run) => context.steps.run(name, run) };
}

export default defineOperation(scriptsReleaseContract, async (input, context) => {
  const scripts = context.subject.provision;
  const release = await context.steps.run('resolve-release', async () => {
    try {
      return scripts.resolveRelease({ channel: input.channel, appOrigin: input.appOrigin });
    } catch (error) {
      throw failed((error as Error).message, { missing: input.appOrigin ? [] : ['app-origin'] });
    }
  });
  if (!input.apply) {
    const plan = await context.steps.run('plan-release', () => scripts.planRelease(release, releaseContext(context)));
    context.steps.skip('apply-release', 'Dry run: pass --apply to build and publish');
    return { status: 'passed', data: { applied: false, ready: plan.blockers.length === 0, ...plan } };
  }
  const result = await scripts.runRelease(release, releaseContext(context));
  return { status: 'passed', data: { applied: true, ...result } };
});
