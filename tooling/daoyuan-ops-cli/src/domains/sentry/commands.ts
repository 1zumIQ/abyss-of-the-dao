import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import { wikiSentryReconcileContract } from './contract';

export const sentryCommands: readonly CommandDefinition[] = [
  command(['sentry', 'reconcile'], wikiSentryReconcileContract),
];
