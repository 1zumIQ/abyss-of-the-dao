import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import {
  acceptanceCleanupContract,
  acceptanceRecordContract,
  acceptanceReportContract,
  acceptanceResourceContract,
  acceptanceStartContract,
} from './contract';

export const acceptanceCommands: readonly CommandDefinition[] = [
  command(['acceptance', 'start'], acceptanceStartContract),
  command(['acceptance', 'record'], acceptanceRecordContract),
  command(['acceptance', 'resource'], acceptanceResourceContract),
  command(['acceptance', 'report'], acceptanceReportContract),
  command(['acceptance', 'cleanup'], acceptanceCleanupContract),
];
