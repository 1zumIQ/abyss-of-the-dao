import type { CommandRegistry } from '../kernel/registry';
import { assertValidRegistry } from '../kernel/registry';

import { assetsCommands } from './assets/commands';
import { authCommands } from './auth/commands';
import { creatorCommands } from './creator/commands';
import { dbCommands } from './db/commands';
import { deployCommands } from './deploy/commands';
import { scriptsCommands } from './scripts/commands';
import { sentryCommands } from './sentry/commands';
import { storageCommands } from './storage/commands';
import { verifyCommands } from './verify/commands';
import { wafCommands } from './waf/commands';

/** Every registered command, one module per domain. */
export const commands: CommandRegistry = [
  ...authCommands,
  ...deployCommands,
  ...dbCommands,
  ...wafCommands,
  ...storageCommands,
  ...assetsCommands,
  ...creatorCommands,
  ...scriptsCommands,
  ...sentryCommands,
  ...verifyCommands,
];

assertValidRegistry(commands);
