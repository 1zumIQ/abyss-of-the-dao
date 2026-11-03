import { defineOperationContract, switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

/** Workshop database operations; contracts only, so `--help` loads no database code. */
const runtime = { workspace: 'apps/workshop' } as const;
// Administrator services read the Workshop server graph.
const administratorRuntime = { workspace: 'apps/workshop', conditions: ['react-server', 'workshop-node'] } as const;
const publisherId = z.string().min(1).describe('Existing publisher ID');

export const dbPreflightContract = defineOperationContract({
  id: 'workshop.db.preflight',
  summary: 'Read database identity, privileges, journal waterline and row counts (read-only)',
  input: z.strictObject({ target: targetSchema }),
  mutating: false,
  runtime,
  timeoutMs: 120_000,
});

export const dbMigrateContract = defineOperationContract({
  id: 'workshop.db.migrate',
  summary: 'Report pending forward migrations; with --apply, run them under the advisory lock',
  input: z.strictObject({ target: targetSchema, apply: switchFlag('Run the pending migrations') }),
  mutating: true,
  runtime,
  timeoutMs: 1_800_000,
});

export const dbVerifyRemoteContract = defineOperationContract({
  id: 'workshop.db.verify-remote',
  summary: 'Verify the remote catalog against the local migration lineage (read-only)',
  input: z.strictObject({ target: targetSchema }),
  mutating: false,
  runtime,
  timeoutMs: 600_000,
});

export const dbBootstrapAdminContract = defineOperationContract({
  id: 'workshop.db.bootstrap-admin',
  summary: 'Bootstrap the first administrator from an existing publisher',
  input: z.strictObject({
    target: targetSchema,
    publisherId,
    apply: switchFlag('Grant the administrator role'),
  }),
  mutating: true,
  runtime: administratorRuntime,
  timeoutMs: 120_000,
});

export const dbGrantRoleContract = defineOperationContract({
  id: 'workshop.db.grant-role',
  summary: 'Grant an operator role to an existing publisher',
  input: z.strictObject({
    target: targetSchema,
    publisherId,
    role: z.enum(['admin', 'moderator']).describe('Role to grant'),
    apply: switchFlag('Grant the role'),
  }),
  mutating: true,
  runtime: administratorRuntime,
  timeoutMs: 120_000,
});
