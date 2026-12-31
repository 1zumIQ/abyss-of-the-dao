import { expect, onTestFinished, vi, type Mock } from 'vitest';

import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

/** The public site origin Workshop route handlers answer for in unit tests. */
export const workshopOrigin = 'https://daoyuan.example';

/** An enabled Workshop zone with a valid public site origin. */
export const enabledWorkshopEnvironment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: workshopOrigin,
});

/** Only the exact flag `true` opens the zone; a near miss must fail closed. */
export const inexactZoneFlagEnvironment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE',
});

export function workshopRequest(pathname: string, init: RequestInit = {}): Request {
  return new Request(`${workshopOrigin}${pathname}`, init);
}

/** Header overrides for a browser mutation; `null` removes a default header. */
export type MutationHeaders = Readonly<Record<string, string | null>>;

/** A same-origin browser mutation, as the Wiki-hosted Workshop client sends it. */
export function browserMutationRequest(
  pathname: string,
  options: Readonly<{ method?: string; headers?: MutationHeaders; body?: BodyInit }> = {},
): Request {
  const headers = new Headers({ Origin: workshopOrigin, 'Sec-Fetch-Site': 'same-origin' });
  for (const [name, value] of Object.entries(options.headers ?? {})) {
    if (value === null) headers.delete(name);
    else headers.set(name, value);
  }
  return workshopRequest(pathname, {
    method: options.method ?? 'POST',
    headers,
    ...(options.body === undefined ? {} : { body: options.body }),
  });
}

/** A same-origin browser JSON mutation; a string body is sent as is. */
export function jsonMutationRequest(
  pathname: string,
  body: unknown,
  options: Readonly<{ method?: string; headers?: MutationHeaders }> = {},
): Request {
  return browserMutationRequest(pathname, {
    method: options.method ?? 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...options.headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** The same mutation sent from another site. */
export function fromForeignOrigin(request: Request): Request {
  request.headers.set('Origin', 'https://foreign.example');
  return request;
}

/** Browser mutation headers the CSRF boundary must refuse with 403. */
export const crossSiteMutationHeaders = [
  ['a missing Origin', { Origin: null, 'Sec-Fetch-Site': null }],
  ['a foreign Origin', { Origin: 'https://foreign.example' }],
  ['cross-site fetch metadata', { 'Sec-Fetch-Site': 'cross-site' }],
] as const satisfies readonly (readonly [string, MutationHeaders])[];

/** Route params whose `then` records any attempt to read them. */
type UnobservedParams = Promise<Readonly<Record<string, string>>> & Readonly<{ then: Mock }>;

export function unobservedParams(): UnobservedParams {
  return { then: vi.fn() } as unknown as UnobservedParams;
}

/** Fields a subsystem adds to its error envelope, such as review's `outcomeUnknown`. */
type ErrorEnvelopeFields = Readonly<Record<string, unknown>>;

/** Asserts the exact versioned Workshop error envelope. */
export async function expectErrorEnvelope(
  response: Response,
  status: number,
  code: string,
  fields: ErrorEnvelopeFields = {},
): Promise<void> {
  expect(response.status).toBe(status);
  const envelope = await response.json() as Readonly<{ data?: Readonly<{ message?: unknown }> }>;
  expect(typeof envelope.data?.message).toBe('string');
  expect(envelope).toEqual({
    schemaVersion: 1,
    data: { code, message: envelope.data?.message, ...fields },
  });
}

/** Asserts a refusal answered before the route params or the body were read. */
export async function expectRefusedBeforeInput(
  response: Response,
  input: Readonly<{ request: Request; params?: UnobservedParams }>,
  status: number,
  code: string,
  fields: ErrorEnvelopeFields = {},
): Promise<void> {
  expect(input.request.bodyUsed).toBe(false);
  if (input.params) expect(input.params.then).not.toHaveBeenCalled();
  await expectErrorEnvelope(response, status, code, fields);
}

/** Asserts a private API response no browser or CDN cache may keep. */
export function expectPrivateNoStore(response: Response): void {
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
}

/** Asserts the exact JSON wire bytes and their declared length. */
export async function expectExactJsonResponse(response: Response, value: unknown): Promise<void> {
  const json = JSON.stringify(value);
  expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
  expect(response.headers.get('content-length'))
    .toBe(String(new TextEncoder().encode(json).byteLength));
  await expect(response.text()).resolves.toBe(json);
}

/** Collects the sanitized failure reports for the rest of the current test. */
export function collectFailureReports(): SanitizedWorkshopFailure[] {
  const reports: SanitizedWorkshopFailure[] = [];
  installWorkshopFailureReporter((error, context) => {
    const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
    if (report) reports.push(report);
    return report;
  });
  onTestFinished(() => installWorkshopFailureReporter(() => undefined));
  return reports;
}
