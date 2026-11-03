import {
  dbBootstrapAdminContract,
  dbGrantRoleContract,
  dbMigrateContract,
  dbPreflightContract,
  dbVerifyRemoteContract,
} from '@daoyuan/workshop/ops/db/contract';

import type { CommandDefinition } from '../registry';
import { command } from '../registry';

const workshop = (name: string) => `@daoyuan/workshop/ops/db/${name}`;

export const dbCommands: readonly CommandDefinition[] = [
  command(['db', 'preflight'], { contract: dbPreflightContract, implementation: workshop('preflight') }),
  command(['db', 'migrate'], { contract: dbMigrateContract, implementation: workshop('migrate') }),
  command(['db', 'verify-remote'], { contract: dbVerifyRemoteContract, implementation: workshop('verify-remote') }),
  command(['db', 'bootstrap-admin'], { contract: dbBootstrapAdminContract, implementation: workshop('bootstrap-admin') }),
  command(['db', 'grant-role'], { contract: dbGrantRoleContract, implementation: workshop('grant-role') }),
];
