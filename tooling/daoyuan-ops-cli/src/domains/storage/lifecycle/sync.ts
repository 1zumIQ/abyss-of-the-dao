import { defineOperation } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { storageLifecycleSyncContract } from '../contract';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../../kernel/step';

export default defineOperation(storageLifecycleSyncContract, Effect.fn('ops-cli.storage.lifecycle.sync')(function* ({ target, apply }, context) {
  const scriptReview = context.subject.provision;
  const credentials = yield* step(context, 'resolve-credentials', portStep(() => scriptReview.credentials(target, provisionContext(context))));
  const result = yield* step(context, apply ? 'apply-lifecycle' : 'plan-lifecycle', portStep(() => (
    scriptReview.syncLifecycle({ target, apply, credentials }, provisionContext(context))
  )));
  return { status: 'passed', data: { ...result, applied: result.state === 'applied' } };
}));
