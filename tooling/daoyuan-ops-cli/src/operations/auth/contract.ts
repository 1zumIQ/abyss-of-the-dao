import { defineOperationContract } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

/** CLI-owned operations touch only local credentials and provider CLIs. */
const runtime = { workspace: 'tooling/daoyuan-ops-cli' } as const;

export const authLoginContract = defineOperationContract({
  id: 'cli.auth.login',
  summary: 'Store the operator token piped on stdin for a target',
  input: z.strictObject({
    target: targetSchema,
    tokenStdin: z.literal(true).describe('Read the token from piped stdin'),
  }),
  mutating: false,
  runtime,
  timeoutMs: 10_000,
  stdin: 'secret',
});

export const authLogoutContract = defineOperationContract({
  id: 'cli.auth.logout',
  summary: 'Remove the stored operator token for a target',
  input: z.strictObject({ target: targetSchema }),
  mutating: false,
  runtime,
  timeoutMs: 10_000,
});

export const authWhoamiContract = defineOperationContract({
  id: 'cli.auth.whoami',
  summary: 'Report the resolved operator credential and its server identity',
  input: z.strictObject({ target: targetSchema }),
  mutating: false,
  runtime,
  timeoutMs: 30_000,
});

export const authCheckContract = defineOperationContract({
  id: 'cli.auth.check',
  summary: 'Check GitHub, Cloudflare Wrangler and Sentry credential readiness',
  input: z.strictObject({}),
  mutating: false,
  runtime,
  timeoutMs: 60_000,
});
