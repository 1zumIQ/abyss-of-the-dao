import { WorkshopTavernHostError } from './diagnostics';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function persistenceFailure(
  reason: ConstructorParameters<typeof WorkshopTavernHostError>[0],
  message: string,
  pathname: string,
  startedAt: number,
  options?: ErrorOptions,
  providerStatus?: number,
): WorkshopTavernHostError {
  return Object.assign(new WorkshopTavernHostError(reason, message, options, providerStatus), {
    request: { method: 'POST', pathname, elapsedMs: Math.round(performance.now() - startedAt) },
  });
}

export async function postTavernJson(
  sourceWindow: Window,
  context: Record<string, unknown>,
  pathname: string,
  body: Readonly<Record<string, unknown>>,
  signal?: AbortSignal,
  onResponse?: () => void,
): Promise<unknown> {
  const startedAt = performance.now();
  const response = await postTavern(
    sourceWindow,
    context,
    pathname,
    body,
    signal,
  );
  // Separates waiting for SillyTavern from reading and parsing its body.
  onResponse?.();
  if (typeof response.json !== 'function') {
    throw persistenceFailure('host-response-invalid', 'SillyTavern persistence was not confirmed', pathname, startedAt);
  }
  try {
    return await response.json.call(response);
  } catch (cause) {
    // Cancelling a read also interrupts its body; that is not a malformed response.
    if (signal?.aborted === true) {
      throw persistenceFailure('host-request-failed', 'SillyTavern request was cancelled', pathname, startedAt, { cause });
    }
    throw persistenceFailure('host-json-invalid', 'SillyTavern response JSON is invalid', pathname, startedAt, { cause });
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
  const startedAt = performance.now();
  let response: unknown;
  try {
    response = await fetch.call(sourceWindow, pathname, request);
  } catch (cause) {
    throw persistenceFailure(
      'host-request-failed',
      signal?.aborted === true ? 'SillyTavern request was cancelled' : 'SillyTavern request failed',
      pathname, startedAt, { cause },
    );
  }
  if (
    !isRecord(response)
    || response.ok !== true
  ) {
    const status = isRecord(response) && typeof response.status === 'number'
      && Number.isInteger(response.status) && response.status >= 100 && response.status <= 599
      ? response.status : undefined;
    throw persistenceFailure(
      status === undefined ? 'host-response-invalid' : 'host-http-error',
      'SillyTavern persistence was not confirmed', pathname, startedAt, undefined, status,
    );
  }
  return response;
}
