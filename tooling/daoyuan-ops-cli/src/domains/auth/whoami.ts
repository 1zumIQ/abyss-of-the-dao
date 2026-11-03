import { OPERATOR_TOKEN_VARIABLE, resolveOperatorToken } from '@daoyuan/cli/credentials';
import { blocked, failed } from '@daoyuan/cli/operation';
import { TARGET_SITE_ORIGINS } from '@daoyuan/cli/target';
import { z } from 'zod';

import { defineOperation } from '../../kernel/operation';
import { authWhoamiContract } from './contract';

export const OPERATOR_WHOAMI_PATH = '/workshop/api/operator/whoami';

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
const errorResponseSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({ code: z.string(), message: z.string() }),
});

async function serverMessage(response: Response): Promise<string> {
  const parsed = errorResponseSchema.safeParse(await response.json().catch(() => null));
  return parsed.success ? `${parsed.data.data.code}: ${parsed.data.data.message}` : `HTTP ${response.status}`;
}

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
  const endpoint = new URL(OPERATOR_WHOAMI_PATH, TARGET_SITE_ORIGINS[input.target]).href;
  const identity = await context.steps.run('query-operator-route', async () => {
    let response: Response;
    try {
      response = await fetch(endpoint, {
        headers: { Accept: 'application/json', Authorization: `Bearer ${credential.value}` },
        redirect: 'error',
        signal: context.signal,
      });
    } catch (error) {
      throw failed(`Could not reach ${endpoint}`, { cause: error });
    }
    switch (response.status) {
      case 200: {
        const parsed = whoamiResponseSchema.safeParse(await response.json().catch(() => null));
        if (!parsed.success) throw failed(`${endpoint} returned an unrecognized identity response`);
        return parsed.data.data;
      }
      case 401:
        throw blocked(`The ${input.target} server rejected the operator token (fingerprint ${credential.fingerprint}); run daoyuan auth login with the token configured for ${input.target}`);
      case 403:
        throw blocked(`The ${input.target} operator Profile is not an active administrator (${await serverMessage(response)}); fix DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID on the server`);
      case 404:
        throw blocked(`The operator route is not enabled on ${input.target}; the server needs DAOYUAN_WORKSHOP_OPERATOR_TOKEN and DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID`);
      default:
        throw failed(`${endpoint} answered ${await serverMessage(response)}`);
    }
  });
  if (identity.environment !== input.target) {
    throw failed(`${endpoint} reports environment ${identity.environment}, not ${input.target}`);
  }
  return {
    status: 'passed',
    data: {
      target: input.target,
      endpoint,
      credential: { source: credential.source, fingerprint: credential.fingerprint },
      operator: identity.operator,
      permissions: identity.permissions,
    },
  };
});
