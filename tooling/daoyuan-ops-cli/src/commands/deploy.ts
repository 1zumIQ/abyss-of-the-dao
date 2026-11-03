import { notificationWorkerDeployCheckContract } from '@daoyuan/notification-worker/ops/deploy/contract';
import { wikiDeployCheckContract, wikiDeployRollbackContract } from '@daoyuan/wiki/ops/deploy/contract';
import { workshopDeployCheckContract } from '@daoyuan/workshop/ops/deploy/contract';

import type { CommandDefinition } from '../registry';
import { selectorCommand } from '../registry';

export const deployCommands: readonly CommandDefinition[] = [
  selectorCommand(['deploy', 'check'], 'app', 'Build an App Worker bundle and dry-run its deploy', [
    { contract: wikiDeployCheckContract, implementation: '@daoyuan/wiki/ops/deploy/check' },
    { contract: workshopDeployCheckContract, implementation: '@daoyuan/workshop/ops/deploy/check' },
    { contract: notificationWorkerDeployCheckContract, implementation: '@daoyuan/notification-worker/ops/deploy/check' },
  ]),
  selectorCommand(['deploy', 'rollback'], 'app', 'Roll an App Worker back to a deployed version', [
    { contract: wikiDeployRollbackContract, implementation: '@daoyuan/wiki/ops/deploy/rollback' },
  ]),
];
