export const fixtureFailureId = 'f17e2026-1020-4000-8000-000000000001';

export function reportCaughtWorkshopBrowserFailure(): string {
  return fixtureFailureId;
}

export function reportWorkshopClientFailure(): string {
  return fixtureFailureId;
}

/** Simulates the opt-in upload offline; `?upload=failed|recorded` previews the other outcomes. */
export async function sendWorkshopClientFailure(): Promise<'sent' | 'recorded' | 'failed'> {
  const outcome = new URLSearchParams(window.location.search).get('upload');
  await new Promise((resolve) => setTimeout(resolve, 900));
  return outcome === 'failed' || outcome === 'recorded' ? outcome : 'sent';
}
