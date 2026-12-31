import { targetSchema } from '@daoyuan/cli/target';
import * as z from 'zod';

import { defineOperationContract, inCli } from '../../kernel/operation';

/** CLI-owned operations touch only local credentials and provider CLIs. */

export const authLoginContract = defineOperationContract({
  id: 'auth.login',
  summary: 'Store the operator token piped on stdin for a target',
  input: z.strictObject({
    target: targetSchema,
    tokenStdin: z.literal(true).describe('Read the token from piped stdin'),
  }),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 10_000,
  stdin: 'secret',
});

export const authLogoutContract = defineOperationContract({
  id: 'auth.logout',
  summary: 'Remove the stored operator token for a target',
  input: z.strictObject({ target: targetSchema }),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 10_000,
});

export const authWhoamiContract = defineOperationContract({
  id: 'auth.whoami',
  summary: 'Report the resolved operator credential and its server identity',
  input: z.strictObject({ target: targetSchema }),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 30_000,
});

export const authCheckContract = defineOperationContract({
  id: 'auth.check',
  summary: 'Check GitHub, Cloudflare Wrangler and Sentry credential readiness',
  input: z.strictObject({}),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 60_000,
});
