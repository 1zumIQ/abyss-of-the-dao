import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { dbBootstrapAdminContract } from './contract';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

export default defineOperation(dbBootstrapAdminContract, Effect.fn('ops-cli.db.bootstrap-admin')(function* (request, context) {
  const { target, apply } = request;
  const identity = context.subject.provision;
  const environment = yield* step(context, 'resolve-connection', portStep(() => (
    identity.environment(target, 'bootstrap-admin', provisionContext(context))
  )));
  yield* step(context, 'check-read-write-target', portStep(() => identity.checkTarget(target, environment)));
  const result = yield* step(context, apply ? 'apply-bootstrap' : 'plan-bootstrap', portStep(() => (
    identity.bootstrapAdmin(request, environment)
  )));
  return { status: 'passed', data: { target, ...result } };
}));
