import { wikiVerifyEnvContract, wikiVerifyImageCacheContract } from '@daoyuan/wiki/ops/verify/contract';
import { workshopVerifySmokeRevalidationContract } from '@daoyuan/workshop/ops/verify/contract';

import { verifyLocalContract } from '../operations/verify/contract';
import type { CommandDefinition } from '../registry';
import { command, selectorCommand } from '../registry';

function local(name: string): string {
  return new URL(`../operations/verify/${name}.ts`, import.meta.url).href;
}

export const verifyCommands: readonly CommandDefinition[] = [
  command(['verify', 'local'], { contract: verifyLocalContract, implementation: local('local') }),
  selectorCommand(['verify', 'env'], 'app', 'Validate an App runtime environment from its env files (names only)', [
    { contract: wikiVerifyEnvContract, implementation: '@daoyuan/wiki/ops/verify/env' },
  ]),
  command(['verify', 'image-cache'], {
    contract: wikiVerifyImageCacheContract,
    implementation: '@daoyuan/wiki/ops/verify/image-cache',
  }),
  command(['verify', 'smoke-revalidation'], {
    contract: workshopVerifySmokeRevalidationContract,
    implementation: '@daoyuan/workshop/ops/verify/smoke-revalidation',
  }),
];
