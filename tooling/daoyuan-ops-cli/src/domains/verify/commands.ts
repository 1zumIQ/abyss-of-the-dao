import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import {
  verifyEnvContract,
  verifyImageCacheContract,
  verifyLocalContract,
  verifySmokeRevalidationContract,
  verifySuiteContract,
} from './contract';

export const verifyCommands: readonly CommandDefinition[] = [
  command(['verify', 'local'], verifyLocalContract),
  command(['verify', 'env'], verifyEnvContract),
  command(['verify', 'image-cache'], verifyImageCacheContract),
  command(['verify', 'smoke-revalidation'], verifySmokeRevalidationContract),
  command(['verify', 'suite'], verifySuiteContract),
];
