import { defineOperation } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { storageCorsSyncContract } from '../contract';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../../kernel/step';

export default defineOperation(storageCorsSyncContract, Effect.fn('ops-cli.storage.cors.sync')(function* ({ target, bucket, apply }, context) {
  const cors = context.subject.provision;
  const credentials = yield* step(context, 'resolve-credentials', portStep(() => cors.credentials(target, provisionContext(context))));
  const result = yield* step(context, apply ? 'apply-cors' : 'plan-cors', portStep(() => (
    cors.sync({ target, bucket, apply, credentials }, provisionContext(context))
  )));
  return { status: 'passed', data: { ...result, applied: result.state === 'applied' } };
}));
