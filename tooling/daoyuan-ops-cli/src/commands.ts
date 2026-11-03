import { assetsCommands } from './commands/assets';
import { authCommands } from './commands/auth';
import { creatorCommands } from './commands/creator';
import { dbCommands } from './commands/db';
import { deployCommands } from './commands/deploy';
import { scriptsCommands } from './commands/scripts';
import { sentryCommands } from './commands/sentry';
import { storageCommands } from './commands/storage';
import { verifyCommands } from './commands/verify';
import { wafCommands } from './commands/waf';
import type { CommandRegistry } from './registry';
import { assertValidRegistry } from './registry';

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
