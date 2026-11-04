import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import { deployCheckContract, deployRollbackContract, deployStatusContract, deployWaitContract } from './contract';

export const deployCommands: readonly CommandDefinition[] = [
  command(['deploy', 'check'], deployCheckContract),
  command(['deploy', 'rollback'], deployRollbackContract),
  command(['deploy', 'status'], deployStatusContract),
  command(['deploy', 'wait'], deployWaitContract),
];
