import { driftOutcome } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { scriptsSyncRulesContract } from './contract';
import { step } from '../../kernel/step';

/** `--check` turns drift into a failure; a dry run otherwise reports the plan and passes. */
export default defineOperation(scriptsSyncRulesContract, Effect.fn('ops-cli.scripts.sync-rules')(function* (input, context) {
  const scripts = context.subject.provision;
  const access = yield* step(context, 'resolve-credentials', portStep(() => scripts.cacheRulesAccess(input.zoneId, provisionContext(context))));
  const summary = yield* step(context, input.apply ? 'apply-rules' : 'plan-rules', portStep(() => (
    scripts.syncCacheRules({ apply: input.apply, ...access }, provisionContext(context))
  )));
  const changes = { update: summary.update.length, add: summary.add.length };
  return { ...driftOutcome('Scripts CDN cache and response header rules', changes, input.check), data: summary };
}));
