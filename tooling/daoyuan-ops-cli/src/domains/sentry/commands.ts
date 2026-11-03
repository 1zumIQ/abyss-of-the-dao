import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import { wikiSentryReconcileContract } from '@daoyuan/ops-cli/contracts/sentry';

export const sentryCommands: readonly CommandDefinition[] = [
  command(['sentry', 'reconcile'], wikiSentryReconcileContract),
];
