import { credentialFingerprint, parseOperatorToken, storeOperatorToken } from '@daoyuan/cli/credentials';
import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../kernel/operation';
import { authLoginContract } from './contract';

export default defineOperation(authLoginContract, async (input, context) => {
  if (context.secretInput === undefined) throw failed('No token was piped on stdin', { missing: ['stdin'] });
  const token = parseOperatorToken(context.secretInput);
  const path = await context.steps.run('store-credential', () => storeOperatorToken(input.target, token, context.environment));
  return { status: 'passed', data: { target: input.target, fingerprint: credentialFingerprint(token), path } };
});
