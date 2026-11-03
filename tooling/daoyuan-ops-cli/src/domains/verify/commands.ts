import type { CommandDefinition } from '../../kernel/registry';
import { command, selectorCommand } from '../../kernel/registry';
import {
  verifyLocalContract,
  wikiVerifyEnvContract,
  wikiVerifyImageCacheContract,
  workshopVerifySmokeRevalidationContract,
} from '@daoyuan/ops-cli/contracts/verify';

export const verifyCommands: readonly CommandDefinition[] = [
  command(['verify', 'local'], verifyLocalContract),
  selectorCommand(['verify', 'env'], 'app', 'Validate an App runtime environment from its env files (names only)', [
    wikiVerifyEnvContract,
  ]),
  command(['verify', 'image-cache'], wikiVerifyImageCacheContract),
  command(['verify', 'smoke-revalidation'], workshopVerifySmokeRevalidationContract),
];
