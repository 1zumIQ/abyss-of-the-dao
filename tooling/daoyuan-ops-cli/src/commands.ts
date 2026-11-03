import { authCommands } from './commands/auth';
import { dbCommands } from './commands/db';
import { wafCommands } from './commands/waf';
import type { CommandRegistry } from './registry';
import { assertValidRegistry } from './registry';

export const commands: CommandRegistry = [
  ...authCommands,
  ...dbCommands,
  ...wafCommands,
];

assertValidRegistry(commands);
