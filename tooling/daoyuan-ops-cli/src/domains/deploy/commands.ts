import type { CommandDefinition } from '../../kernel/registry';
import { selectorCommand } from '../../kernel/registry';
import {
  checkIpDeployCheckContract,
  notificationWorkerDeployCheckContract,
  wikiDeployCheckContract,
  wikiDeployRollbackContract,
  workshopDeployCheckContract,
} from '@daoyuan/ops-cli/contracts/deploy';

export const deployCommands: readonly CommandDefinition[] = [
  selectorCommand(['deploy', 'check'], 'app', 'Build an App Worker bundle and dry-run its deploy', [
    wikiDeployCheckContract,
    workshopDeployCheckContract,
    notificationWorkerDeployCheckContract,
    checkIpDeployCheckContract,
  ]),
  selectorCommand(['deploy', 'rollback'], 'app', 'Roll an App Worker back to a deployed version', [
    wikiDeployRollbackContract,
  ]),
];
