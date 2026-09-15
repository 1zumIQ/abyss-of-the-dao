import { WorkshopTavernHostError } from './diagnostics';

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
    throw new WorkshopTavernHostError('host-response-invalid', 'SillyTavern persistence was not confirmed');
  }
  try {
    return await response.json.call(response);
  } catch (cause) {
    throw new WorkshopTavernHostError('host-json-invalid', 'SillyTavern response JSON is invalid', { cause });
  }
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
    throw new WorkshopTavernHostError('host-capability-unavailable', 'SillyTavern persistence reader is unavailable');
  }
  const rawHeaders: unknown = getRequestHeaders.call(context);
  if (
    !isRecord(rawHeaders)
    || Object.values(rawHeaders).some((value) => typeof value !== 'string')
  ) {
    throw new WorkshopTavernHostError('host-capability-unavailable', 'SillyTavern persistence reader is unavailable');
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
  let response: unknown;
  try {
    response = await fetch.call(sourceWindow, pathname, request);
  } catch (cause) {
    throw new WorkshopTavernHostError('host-request-failed', 'SillyTavern request failed', { cause });
  }
  if (
    !isRecord(response)
    || response.ok !== true
  ) {
    const status = isRecord(response) && typeof response.status === 'number'
      && Number.isInteger(response.status) && response.status >= 100 && response.status <= 599
      ? response.status : undefined;
    throw new WorkshopTavernHostError(
      status === undefined ? 'host-response-invalid' : 'host-http-error',
      'SillyTavern persistence was not confirmed', undefined, status,
    );
  }
  return response;
}
