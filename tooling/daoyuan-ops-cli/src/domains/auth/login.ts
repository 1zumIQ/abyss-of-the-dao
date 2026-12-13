import { credentialFingerprint, parseOperatorToken, storeOperatorToken } from '@daoyuan/cli/credentials';
import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { authLoginContract } from './contract';
import { step } from '../../kernel/step';

export default defineOperation(authLoginContract, Effect.fn('ops-cli.auth.login')(function* (input, context) {
  if (context.secretInput === undefined) return yield* Effect.fail(failed('No token was piped on stdin', { missing: ['stdin'] }));
  const token = parseOperatorToken(context.secretInput);
  const path = yield* step(context, 'store-credential', portStep(() => storeOperatorToken(input.target, token, context.environment)));
  return { status: 'passed', data: { target: input.target, fingerprint: credentialFingerprint(token), path } };
}));
