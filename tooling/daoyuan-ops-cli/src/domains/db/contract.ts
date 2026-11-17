import { switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

import { defineOperationContract, inProvision } from '../../kernel/operation';

/** Workshop database operations. */
const publisherId = z.string().min(1).describe('Existing publisher ID');

export const dbWikiHistoryPruneContract = defineOperationContract({
  id: 'db.wiki-history.prune',
  summary: 'Plan removal of named Workshop Wiki runs and revisions; with --apply, remove them',
  input: z.strictObject({
    target: targetSchema,
    run: z.array(z.uuid()).optional().describe('Generation run ID to delete, including all its results (repeatable)'),
    revision: z.array(z.uuid()).optional().describe('Wiki entry revision ID to delete (repeatable)'),
    apply: switchFlag('Remove the named records in one database transaction'),
  }),
  mutating: true,
  runsIn: inProvision('wikiHistory'),
  timeoutMs: 120_000,
});

export const dbPreflightContract = defineOperationContract({
  id: 'db.preflight',
  summary: 'Read database identity, privileges, journal waterline and row counts (read-only)',
  input: z.strictObject({ target: targetSchema }),
  mutating: false,
  runsIn: inProvision('database'),
  timeoutMs: 120_000,
});

export const dbMigrateContract = defineOperationContract({
  id: 'db.migrate',
  summary: 'Report pending forward migrations; with --apply, run them under the advisory lock',
  input: z.strictObject({ target: targetSchema, apply: switchFlag('Run the pending migrations') }),
  mutating: true,
  runsIn: inProvision('database'),
  timeoutMs: 1_800_000,
});

export const dbVerifyRemoteContract = defineOperationContract({
  id: 'db.verify-remote',
  summary: 'Verify the remote catalog against the local migration lineage (read-only)',
  input: z.strictObject({ target: targetSchema }),
  mutating: false,
  runsIn: inProvision('database'),
  timeoutMs: 600_000,
});

export const dbBootstrapAdminContract = defineOperationContract({
  id: 'db.bootstrap-admin',
  summary: 'Bootstrap the first administrator from an existing publisher',
  input: z.strictObject({
    target: targetSchema,
    publisherId,
    apply: switchFlag('Grant the administrator role'),
  }),
  mutating: true,
  runsIn: inProvision('identity'),
  timeoutMs: 120_000,
});

export const dbGrantRoleContract = defineOperationContract({
  id: 'db.grant-role',
  summary: 'Grant an operator role to an existing publisher',
  input: z.strictObject({
    target: targetSchema,
    publisherId,
    role: z.enum(['admin', 'moderator']).describe('Role to grant'),
    apply: switchFlag('Grant the role'),
  }),
  mutating: true,
  runsIn: inProvision('identity'),
  timeoutMs: 120_000,
});

export const dbEntryContentBackfillContract = defineOperationContract({
  id: 'db.entry-content-backfill',
  summary: 'Plan the move of inline Regex/script bodies to resources; with --apply, convert packages and write a receipt',
  input: z.strictObject({
    target: targetSchema,
    maxPackages: z.string().regex(/^[1-9]\d{0,5}$/u).optional()
      .describe('Packages converted by this run (default 100); rerun to continue'),
    apply: switchFlag('Write resources, references and converted rows'),
  }),
  mutating: true,
  runsIn: inProvision('entryContentBackfill'),
  timeoutMs: 1_800_000,
});

export const dbEntryContentVerifyContract = defineOperationContract({
  id: 'db.entry-content-verify',
  summary: 'Verify that no inline Regex/script body remains and every resource reference agrees (read-only)',
  input: z.strictObject({ target: targetSchema }),
  mutating: false,
  runsIn: inProvision('entryContentBackfill'),
  timeoutMs: 1_800_000,
});
