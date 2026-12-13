import { removeOperatorToken } from '@daoyuan/cli/credentials';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { authLogoutContract } from './contract';
import { step } from '../../kernel/step';

export default defineOperation(authLogoutContract, Effect.fn('ops-cli.auth.logout')(function* (input, context) {
  const removed = yield* step(context, 'remove-credential', portStep(() => removeOperatorToken(input.target, context.environment)));
  return { status: 'passed', data: { target: input.target, removed } };
}));
