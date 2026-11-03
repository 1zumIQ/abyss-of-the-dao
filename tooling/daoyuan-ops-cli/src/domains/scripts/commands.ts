import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import { scriptsBuildContract, scriptsReleaseContract, scriptsSyncRulesContract } from './contract';

export const scriptsCommands: readonly CommandDefinition[] = [
  command(['scripts', 'build'], scriptsBuildContract),
  command(['scripts', 'release'], scriptsReleaseContract),
  command(['scripts', 'sync-rules'], scriptsSyncRulesContract),
];
