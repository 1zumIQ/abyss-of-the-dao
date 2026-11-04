import { failed } from '@daoyuan/cli/operation';
import { createOperatorClient, OPERATOR_ROUTE_ROOT, resolveOperatorCredential } from '@daoyuan/cli/operator';
import { z } from 'zod';

import { defineOperation } from '../../kernel/operation';
import { authWhoamiContract } from './contract';

export const OPERATOR_WHOAMI_PATH = `${OPERATOR_ROUTE_ROOT}/whoami`;

// The Workshop operator whoami wire contract, version 1.
const whoamiResponseSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({
    environment: z.enum(['development', 'preview', 'production']),
    operator: z.object({
      profileId: z.string(),
      publisherId: z.string(),
      roles: z.array(z.string()),
    }),
    permissions: z.array(z.string()),
  }),
});

export default defineOperation(authWhoamiContract, async (input, context) => {
  const credential = await context.steps.run('resolve-credential', () => (
    resolveOperatorCredential(input.target, context.environment)
  ));
  const client = createOperatorClient(input.target, credential, context.signal);
  const endpoint = client.url(OPERATOR_WHOAMI_PATH);
  const identity = await context.steps.run('query-operator-route', async () => (
    (await client.json({ path: OPERATOR_WHOAMI_PATH, schema: whoamiResponseSchema })).data.data
  ));
  if (identity.environment !== input.target) {
    throw failed(`${endpoint} reports environment ${identity.environment}, not ${input.target}`);
  }
  return {
    status: 'passed',
    data: {
      target: input.target,
      endpoint,
      credential: client.credential,
      operator: identity.operator,
      permissions: identity.permissions,
    },
  };
});
