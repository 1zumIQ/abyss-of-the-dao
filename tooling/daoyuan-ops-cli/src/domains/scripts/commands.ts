import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import { cdnBuildContract, cdnReleaseContract, cdnSyncRulesContract } from './contract';

export const scriptsCommands: readonly CommandDefinition[] = [
  command(['scripts', 'build'], cdnBuildContract),
  command(['scripts', 'release'], cdnReleaseContract),
  command(['scripts', 'sync-rules'], cdnSyncRulesContract),
];
