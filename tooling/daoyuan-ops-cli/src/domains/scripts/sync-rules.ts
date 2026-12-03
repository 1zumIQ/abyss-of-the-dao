import { driftOutcome } from '@daoyuan/cli/operation';

import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { scriptsSyncRulesContract } from './contract';

/** `--check` turns drift into a failure; a dry run otherwise reports the plan and passes. */
export default defineOperation(scriptsSyncRulesContract, async (input, context) => {
  const scripts = context.subject.provision;
  const access = await context.steps.run('resolve-credentials', () => scripts.cacheRulesAccess(input.zoneId, provisionContext(context)));
  const summary = await context.steps.run(input.apply ? 'apply-rules' : 'plan-rules', () => (
    scripts.syncCacheRules({ apply: input.apply, ...access }, provisionContext(context))
  ));
  const changes = { update: summary.update.length, add: summary.add.length };
  return { ...driftOutcome('Scripts CDN cache and response header rules', changes, input.check), data: summary };
});
