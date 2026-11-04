import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import {
  versionBuildContract,
  versionBumpContract,
  versionCompatibilityCheckContract,
  versionDiffContract,
  versionExtractContract,
  versionGenerateContract,
  versionImagesRefreshContract,
  versionInspectContract,
  versionRegisterContract,
  versionSummariesPlanContract,
  versionSummariesUpdateContract,
  versionValidateContract,
} from './contract';

export const versionCommands: readonly CommandDefinition[] = [
  command(['version', 'inspect'], versionInspectContract),
  command(['version', 'extract'], versionExtractContract),
  command(['version', 'diff'], versionDiffContract),
  command(['version', 'compatibility', 'check'], versionCompatibilityCheckContract),
  command(['version', 'register'], versionRegisterContract),
  command(['version', 'images', 'refresh'], versionImagesRefreshContract),
  command(['version', 'summaries', 'plan'], versionSummariesPlanContract),
  command(['version', 'summaries', 'update'], versionSummariesUpdateContract),
  command(['version', 'generate'], versionGenerateContract),
  command(['version', 'build'], versionBuildContract),
  command(['version', 'validate'], versionValidateContract),
  command(['version', 'bump'], versionBumpContract),
];
