export const fixtureFailureId = 'f17e2026-1020-4000-8000-000000000002';

export function reportWikiClientFailure(_error: unknown, operation: string) {
  return { failureId: fixtureFailureId, operation };
}
