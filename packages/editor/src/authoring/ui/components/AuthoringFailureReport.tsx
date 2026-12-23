'use client';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';

import { workshopAuthoringFailureDetails } from '../failures';

/**
 * The copyable report of a failed read or action beside the message that names
 * it. A failure without request facts, such as a local check, has none.
 */
export function AuthoringFailureReport({ error, operation, compact = false }: Readonly<{
  error: unknown;
  operation: string;
  compact?: boolean;
}>) {
  const details = workshopAuthoringFailureDetails(error, operation);
  return details ? <FailureDetails {...details} compact={compact} /> : null;
}
