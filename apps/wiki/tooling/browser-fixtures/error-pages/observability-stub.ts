export const fixtureFailureId = 'f17e2026-1020-4000-8000-000000000002';

export function reportWikiClientFailure(_error: unknown, operation: string) {
  return { failureId: fixtureFailureId, operation };
}

/** Simulates the opt-in upload offline; `?upload=failed` previews the other outcome. */
export async function sendWikiClientFailure(): Promise<'sent' | 'failed'> {
  const outcome = new URLSearchParams(window.location.search).get('upload');
  await new Promise((resolve) => setTimeout(resolve, 900));
  return outcome === 'failed' ? outcome : 'sent';
}
