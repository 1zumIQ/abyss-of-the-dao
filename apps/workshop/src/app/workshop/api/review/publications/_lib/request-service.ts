import 'server-only';

/**
 * Compatibility entry for colocated route tests. Publication-review
 * application orchestration is owned by the review module.
 */
export * from '@/modules/review/server/publication-request-service';
