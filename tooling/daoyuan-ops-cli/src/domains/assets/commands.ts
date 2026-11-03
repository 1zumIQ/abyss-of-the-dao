import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import { imagesCleanContract, imagesSyncContract, imagesVerifyContract } from './contract';

export const assetsCommands: readonly CommandDefinition[] = [
  command(['assets', 'images', 'verify'], imagesVerifyContract),
  command(['assets', 'images', 'sync'], imagesSyncContract),
  command(['assets', 'images', 'clean'], imagesCleanContract),
];
