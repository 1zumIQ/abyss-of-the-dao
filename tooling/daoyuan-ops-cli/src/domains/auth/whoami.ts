import { failed } from '@daoyuan/cli/operation';
import { createOperatorClient, OPERATOR_ROUTE_ROOT, resolveOperatorCredential } from '@daoyuan/cli/operator';
import { z } from 'zod';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { authWhoamiContract } from './contract';
import { step } from '../../kernel/step';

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

export default defineOperation(authWhoamiContract, Effect.fn('ops-cli.auth.whoami')(function* (input, context) {
  const credential = yield* step(context, 'resolve-credential', portStep(() => (
    resolveOperatorCredential(input.target, context.environment, context.repositoryRoot)
  )));
  const client = createOperatorClient(input.target, credential, context.signal);
  const endpoint = client.url(OPERATOR_WHOAMI_PATH);
  const identity = yield* step(context, 'query-operator-route', Effect.gen(function* () {
  return (
    (yield* awaitPort(client.json({ path: OPERATOR_WHOAMI_PATH, schema: whoamiResponseSchema }))).data.data
  );
}));
  if (identity.environment !== input.target) {
    return yield* Effect.fail(failed(`${endpoint} reports environment ${identity.environment}, not ${input.target}`));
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
}));
