import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import { wikiPublishContract, wikiStatusContract } from './contract';

export const wikiCommands: readonly CommandDefinition[] = [
  command(['wiki', 'publish'], wikiPublishContract),
  command(['wiki', 'status'], wikiStatusContract),
];
