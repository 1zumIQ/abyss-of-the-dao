import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import {
  responseStoreApplyContract,
  responseStorePreviewContract,
  storageCorsSyncContract,
  storageLifecycleSyncContract,
  storageReviewSdkPublishContract,
} from '@daoyuan/ops-cli/contracts/storage';

export const storageCommands: readonly CommandDefinition[] = [
  command(['storage', 'cors', 'sync'], storageCorsSyncContract),
  command(['storage', 'lifecycle', 'sync'], storageLifecycleSyncContract),
  command(['storage', 'review-sdk', 'publish'], storageReviewSdkPublishContract),
  command(['storage', 'response-store', 'preview'], responseStorePreviewContract),
  command(['storage', 'response-store', 'apply'], responseStoreApplyContract),
];
