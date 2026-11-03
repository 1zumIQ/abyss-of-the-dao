import {
  cdnBuildContract,
  cdnReleaseContract,
  cdnSyncRulesContract,
} from '@daoyuan/scripts/ops/cdn/contract';

import type { CommandDefinition } from '../registry';
import { command } from '../registry';

const cdn = (name: string) => `@daoyuan/scripts/ops/cdn/${name}`;

export const scriptsCommands: readonly CommandDefinition[] = [
  command(['scripts', 'build'], { contract: cdnBuildContract, implementation: cdn('build') }),
  command(['scripts', 'release'], { contract: cdnReleaseContract, implementation: cdn('release') }),
  command(['scripts', 'sync-rules'], { contract: cdnSyncRulesContract, implementation: cdn('sync-rules') }),
];
