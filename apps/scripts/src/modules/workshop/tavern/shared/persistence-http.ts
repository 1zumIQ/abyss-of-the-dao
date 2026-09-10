function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function postTavernJson(
  sourceWindow: Window,
  context: Record<string, unknown>,
  pathname: string,
  body: Readonly<Record<string, unknown>>,
  signal?: AbortSignal,
): Promise<unknown> {
  const response = await postTavern(
    sourceWindow,
    context,
    pathname,
    body,
    signal,
  );
  if (typeof response.json !== 'function') {
    throw new TypeError('SillyTavern persistence was not confirmed');
  }
  return response.json.call(response);
}

export async function postTavern(
  sourceWindow: Window,
  context: Record<string, unknown>,
  pathname: string,
  body: Readonly<Record<string, unknown>>,
  signal?: AbortSignal,
  onSubmissionStarted?: () => void,
): Promise<Record<string, unknown>> {
  const fetch = (sourceWindow as Window & Record<string, unknown>).fetch;
  const getRequestHeaders = context.getRequestHeaders;
  if (typeof fetch !== 'function' || typeof getRequestHeaders !== 'function') {
    throw new TypeError('SillyTavern persistence reader is unavailable');
  }
  const rawHeaders: unknown = getRequestHeaders.call(context);
  if (
    !isRecord(rawHeaders)
    || Object.values(rawHeaders).some((value) => typeof value !== 'string')
  ) {
    throw new TypeError('SillyTavern persistence reader is unavailable');
  }
  const headers = Object.fromEntries(Object.entries(rawHeaders)) as Record<
    string,
    string
  >;
  const request: RequestInit = {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    cache: 'no-cache',
    ...(signal ? { signal } : {}),
  };
  // Preparation can still fail without submitting. Once fetch is invoked its
  // failure cannot prove that the server did not commit the mutation.
  onSubmissionStarted?.();
  const response: unknown = await fetch.call(sourceWindow, pathname, request);
  if (
    !isRecord(response)
    || response.ok !== true
  ) {
    throw new TypeError('SillyTavern persistence was not confirmed');
  }
  return response;
}
