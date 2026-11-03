import { removeOperatorToken } from '@daoyuan/cli/credentials';
import { defineOperation } from '@daoyuan/cli/operation';

import { authLogoutContract } from './contract';

export default defineOperation(authLogoutContract, async (input, context) => {
  const removed = await context.steps.run('remove-credential', () => removeOperatorToken(input.target, context.environment));
  return { status: 'passed', data: { target: input.target, removed } };
});
