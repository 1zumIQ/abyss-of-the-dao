import {
  scriptsBuildContract,
  scriptsReleaseContract,
  scriptsSyncRulesContract,
} from '@daoyuan/scripts/ops/scripts/contract';

import type { CommandDefinition } from '../registry';
import { command } from '../registry';

const scripts = (name: string) => `@daoyuan/scripts/ops/scripts/${name}`;

export const scriptsCommands: readonly CommandDefinition[] = [
  command(['scripts', 'build'], { contract: scriptsBuildContract, implementation: scripts('build') }),
  command(['scripts', 'release'], { contract: scriptsReleaseContract, implementation: scripts('release') }),
  command(['scripts', 'sync-rules'], { contract: scriptsSyncRulesContract, implementation: scripts('sync-rules') }),
];
