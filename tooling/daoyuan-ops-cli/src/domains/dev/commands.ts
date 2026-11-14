import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import { devStartContract } from './contract';

export const devCommands: readonly CommandDefinition[] = [
  command(['dev', 'start'], devStartContract),
];
