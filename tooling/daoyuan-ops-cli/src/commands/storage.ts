import { responseStoreApplyContract, responseStorePreviewContract } from '@daoyuan/response-store-tooling/ops/contract';
import { storageCorsSyncContract, storageLifecycleSyncContract } from '@daoyuan/workshop/ops/storage/contract';

import type { CommandDefinition } from '../registry';
import { command } from '../registry';

const responseStore = (name: string) => `@daoyuan/response-store-tooling/ops/${name}`;
const workshop = (name: string) => `@daoyuan/workshop/ops/storage/${name}`;

export const storageCommands: readonly CommandDefinition[] = [
  command(['storage', 'cors', 'sync'], { contract: storageCorsSyncContract, implementation: workshop('cors-sync') }),
  command(['storage', 'lifecycle', 'sync'], {
    contract: storageLifecycleSyncContract,
    implementation: workshop('lifecycle-sync'),
  }),
  command(['storage', 'response-store', 'preview'], {
    contract: responseStorePreviewContract,
    implementation: responseStore('preview'),
  }),
  command(['storage', 'response-store', 'apply'], {
    contract: responseStoreApplyContract,
    implementation: responseStore('apply'),
  }),
];
