import { OPERATOR_TOKEN_VARIABLE, resolveOperatorToken } from '@daoyuan/cli/credentials';
import { blocked, defineOperation } from '@daoyuan/cli/operation';

import { authWhoamiContract } from './contract';

export default defineOperation(authWhoamiContract, async (input, context) => {
  const credential = await context.steps.run('resolve-credential', async () => {
    const resolved = await resolveOperatorToken(input.target, context.environment);
    if (!resolved) {
      throw blocked(`No operator token for ${input.target}; set ${OPERATOR_TOKEN_VARIABLE} or run daoyuan auth login`, {
        missing: [OPERATOR_TOKEN_VARIABLE],
      });
    }
    return resolved;
  });
  context.steps.skip('query-operator-route', 'The Workshop operator route is Planned');
  return {
    status: 'blocked',
    reason: 'The Workshop operator route (/workshop/api/operator/**) is not deployed; server identity cannot be verified',
    data: { target: input.target, credential: { source: credential.source, fingerprint: credential.fingerprint } },
  };
});
