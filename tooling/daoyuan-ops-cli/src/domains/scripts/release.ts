import { failed } from '@daoyuan/cli/operation';

import type { ReleaseContext } from '@daoyuan/app-manifest/provisions';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { defineOperation, type CapabilityContext } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { scriptsReleaseContract } from './contract';
import { step } from '../../kernel/step';

/** The release reports its own steps through the operation's step recorder. */
function releaseContext(context: CapabilityContext): ReleaseContext {
  return { ...provisionContext(context), runStep: (name, run) => context.steps.run(name, run) };
}

export default defineOperation(scriptsReleaseContract, Effect.fn('ops-cli.scripts.release')(function* (input, context) {
  const scripts = context.subject.provision;
  const release = yield* step(context, 'resolve-release', Effect.try({
    try: () => scripts.resolveRelease({ channel: input.channel, appOrigin: input.appOrigin }),
    catch: (error) => failed((error as Error).message, { missing: input.appOrigin ? [] : ['app-origin'] }),
  }));
  if (!input.apply) {
    const plan = yield* step(context, 'plan-release', portStep(() => scripts.planRelease(release, releaseContext(context))));
    context.steps.skip('apply-release', 'Dry run: pass --apply to build and publish');
    return { status: 'passed', data: { applied: false, ready: plan.blockers.length === 0, ...plan } };
  }
  const result = yield* awaitPort(scripts.runRelease(release, releaseContext(context)));
  return { status: 'passed', data: { applied: true, ...result } };
}));
