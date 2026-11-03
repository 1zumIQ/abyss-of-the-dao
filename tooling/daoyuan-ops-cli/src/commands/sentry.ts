import { wikiSentryReconcileContract } from '@daoyuan/wiki/ops/sentry/contract';

import type { CommandDefinition } from '../registry';
import { command } from '../registry';

export const sentryCommands: readonly CommandDefinition[] = [
  command(['sentry', 'reconcile'], {
    contract: wikiSentryReconcileContract,
    implementation: '@daoyuan/wiki/ops/sentry/reconcile',
  }),
];
