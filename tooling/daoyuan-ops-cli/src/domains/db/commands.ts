import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import {
  dbBootstrapAdminContract,
  dbGrantRoleContract,
  dbMigrateContract,
  dbPreflightContract,
  dbVerifyRemoteContract,
  dbWikiHistoryPruneContract,
} from './contract';

export const dbCommands: readonly CommandDefinition[] = [
  command(['db', 'preflight'], dbPreflightContract),
  command(['db', 'migrate'], dbMigrateContract),
  command(['db', 'verify-remote'], dbVerifyRemoteContract),
  command(['db', 'bootstrap-admin'], dbBootstrapAdminContract),
  command(['db', 'grant-role'], dbGrantRoleContract),
  command(['db', 'wiki-history', 'prune'], dbWikiHistoryPruneContract),
];
