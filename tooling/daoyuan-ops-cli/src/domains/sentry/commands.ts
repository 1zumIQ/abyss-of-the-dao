import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import { sentryReconcileContract } from './contract';

export const sentryCommands: readonly CommandDefinition[] = [
  command(['sentry', 'reconcile'], sentryReconcileContract),
];
