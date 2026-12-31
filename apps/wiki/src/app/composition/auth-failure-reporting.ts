import type { AuthFailureReport } from '@daoyuan/auth/wiki/client';
import { reportWikiClientFailure } from '@daoyuan/wiki-observability/client';

/** Reports Auth browser failures through the Wiki's failure channel. */
export function reportWikiAuthFailure(error: unknown, report: AuthFailureReport) {
  reportWikiClientFailure(error, { operation: 'auth', ...report });
}
