import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { dbGrantRoleContract } from './contract';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

export default defineOperation(dbGrantRoleContract, Effect.fn('ops-cli.db.grant-role')(function* ({ target, publisherId, role, apply }, context) {
  const identity = context.subject.provision;
  const environment = yield* step(context, 'resolve-connection', portStep(() => (
    identity.environment(target, role === 'admin' ? 'grant-admin' : 'grant-moderator', provisionContext(context))
  )));
  yield* step(context, 'check-read-write-target', portStep(() => identity.checkTarget(target, environment)));
  const outcome = yield* step(context, apply ? 'apply-grant' : 'plan-grant', portStep(() => (
    identity.grantRole({ target, publisherId, role, apply }, environment)
  )));
  return { status: 'passed', data: { target, ...outcome, applied: outcome.mode === 'applied' } };
}));
