import { creatorBuildContract } from '@daoyuan/scripts/ops/creator/contract';

import type { CommandDefinition } from '../registry';
import { command } from '../registry';

export const creatorCommands: readonly CommandDefinition[] = [
  command(['creator', 'build'], { contract: creatorBuildContract, implementation: '@daoyuan/scripts/ops/creator/build' }),
];
