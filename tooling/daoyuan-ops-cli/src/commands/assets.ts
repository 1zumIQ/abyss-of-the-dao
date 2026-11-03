import {
  imagesCleanContract,
  imagesSyncContract,
  imagesVerifyContract,
} from '@daoyuan/data/ops/images/contract';

import type { CommandDefinition } from '../registry';
import { command } from '../registry';

const data = (name: string) => `@daoyuan/data/ops/images/${name}`;

export const assetsCommands: readonly CommandDefinition[] = [
  command(['assets', 'images', 'verify'], { contract: imagesVerifyContract, implementation: data('verify') }),
  command(['assets', 'images', 'sync'], { contract: imagesSyncContract, implementation: data('sync') }),
  command(['assets', 'images', 'clean'], { contract: imagesCleanContract, implementation: data('clean') }),
];
