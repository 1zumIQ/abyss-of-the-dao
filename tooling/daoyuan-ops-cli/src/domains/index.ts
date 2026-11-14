import type { CommandRegistry } from '../kernel/registry';
import { assertValidRegistry } from '../kernel/registry';

import { acceptanceCommands } from './acceptance/commands';
import { assetsCommands } from './assets/commands';
import { authCommands } from './auth/commands';
import { creatorCommands } from './creator/commands';
import { dbCommands } from './db/commands';
import { deployCommands } from './deploy/commands';
import { devCommands } from './dev/commands';
import { scriptsCommands } from './scripts/commands';
import { sentryCommands } from './sentry/commands';
import { storageCommands } from './storage/commands';
import { tavernCommands } from './tavern/commands';
import { verifyCommands } from './verify/commands';
import { versionCommands } from './version/commands';
import { wafCommands } from './waf/commands';
import { wikiCommands } from './wiki/commands';
import { workshopCommands } from './workshop/commands';

/** Every registered command, one module per domain. */
export const commands: CommandRegistry = [
  ...authCommands,
  ...devCommands,
  ...deployCommands,
  ...dbCommands,
  ...wafCommands,
  ...storageCommands,
  ...assetsCommands,
  ...creatorCommands,
  ...workshopCommands,
  ...scriptsCommands,
  ...sentryCommands,
  ...verifyCommands,
  ...tavernCommands,
  ...acceptanceCommands,
  ...versionCommands,
  ...wikiCommands,
];

assertValidRegistry(commands);
