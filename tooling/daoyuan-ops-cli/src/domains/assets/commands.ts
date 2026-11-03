import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import { imagesCleanContract, imagesSyncContract, imagesVerifyContract } from '@daoyuan/ops-cli/contracts/assets';

export const assetsCommands: readonly CommandDefinition[] = [
  command(['assets', 'images', 'verify'], imagesVerifyContract),
  command(['assets', 'images', 'sync'], imagesSyncContract),
  command(['assets', 'images', 'clean'], imagesCleanContract),
];
