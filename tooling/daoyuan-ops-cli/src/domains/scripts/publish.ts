import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { scriptsPublishContract } from './contract';

/** A dry run uploads nothing; it reports the objects a publish or promotion would write. */
export default defineOperation(scriptsPublishContract, async (input, context) => {
  await context.steps.run(input.apply ? 'publish' : 'plan-publish', () => context.subject.provision.publish({
    channel: input.channel,
    ...(input.appOrigin === undefined ? {} : { appOrigin: input.appOrigin }),
    ...(input.promote === undefined ? {} : { promote: input.promote }),
    allowDirty: input.allowDirty,
    dryRun: !input.apply,
  }, provisionContext(context)));
  return {
    status: 'passed',
    data: { channel: input.channel, applied: input.apply, promote: input.promote ?? null },
  };
});
