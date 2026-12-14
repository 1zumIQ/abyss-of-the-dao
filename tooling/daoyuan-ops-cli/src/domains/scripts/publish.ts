import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { scriptsPublishContract } from './contract';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

/** A dry run uploads nothing; it reports the objects a publish or promotion would write. */
export default defineOperation(scriptsPublishContract, Effect.fn('ops-cli.scripts.publish')(function* (input, context) {
  yield* step(context, input.apply ? 'publish' : 'plan-publish', portStep(() => context.subject.provision.publish({
    channel: input.channel,
    ...(input.appOrigin === undefined ? {} : { appOrigin: input.appOrigin }),
    ...(input.promote === undefined ? {} : { promote: input.promote }),
    allowDirty: input.allowDirty,
    dryRun: !input.apply,
  }, provisionContext(context))));
  return {
    status: 'passed',
    data: { channel: input.channel, applied: input.apply, promote: input.promote ?? null },
  };
}));
