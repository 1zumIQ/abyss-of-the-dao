// eslint-disable-next-line daoyuan-boundaries/path-imports -- Keep the existing settings lookup without importing reporting entrypoints.
export { readWorkshopBrowserSentryDsn } from '../../../src/platform/observability/environment';

export const fixtureFailureId = 'f17e2026-1020-4000-8000-000000000001';

export function reportCaughtWorkshopBrowserFailure(): string {
  return fixtureFailureId;
}

export function reportWorkshopClientFailure(): string {
  return fixtureFailureId;
}
