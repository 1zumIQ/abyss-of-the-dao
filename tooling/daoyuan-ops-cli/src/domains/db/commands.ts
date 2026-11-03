import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import {
  dbBootstrapAdminContract,
  dbGrantRoleContract,
  dbMigrateContract,
  dbPreflightContract,
  dbVerifyRemoteContract,
} from '@daoyuan/ops-cli/contracts/db';

export const dbCommands: readonly CommandDefinition[] = [
  command(['db', 'preflight'], dbPreflightContract),
  command(['db', 'migrate'], dbMigrateContract),
  command(['db', 'verify-remote'], dbVerifyRemoteContract),
  command(['db', 'bootstrap-admin'], dbBootstrapAdminContract),
  command(['db', 'grant-role'], dbGrantRoleContract),
];
