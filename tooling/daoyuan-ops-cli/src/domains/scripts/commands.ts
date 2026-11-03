import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import {
  scriptsBuildContract,
  scriptsPublishContract,
  scriptsReleaseContract,
  scriptsSyncRulesContract,
} from '@daoyuan/ops-cli/contracts/scripts';

export const scriptsCommands: readonly CommandDefinition[] = [
  command(['scripts', 'build'], scriptsBuildContract),
  command(['scripts', 'publish'], scriptsPublishContract),
  command(['scripts', 'release'], scriptsReleaseContract),
  command(['scripts', 'sync-rules'], scriptsSyncRulesContract),
];
