import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import { creatorBuildContract } from '@daoyuan/ops-cli/contracts/creator';

export const creatorCommands: readonly CommandDefinition[] = [
  command(['creator', 'build'], creatorBuildContract),
];
