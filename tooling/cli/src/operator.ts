import { z } from 'zod';

import { OPERATOR_TOKEN_VARIABLE, resolveOperatorToken, type ResolvedCredential } from '@daoyuan/cli/credentials';
import { blocked, failed } from '@daoyuan/cli/operation';
import { TARGET_SITE_ORIGINS, type Target } from '@daoyuan/cli/target';

/**
 * Authenticated calls to the Workshop routes of a target as the configured
 * operator. Every request carries the operator Bearer token, refuses
 * redirects and decodes its body from `unknown`; failures map to outcome
 * errors that name the credential by fingerprint only, never by value.
 */
export const OPERATOR_ROUTE_ROOT = '/workshop/api/operator';

type Environment = Readonly<Record<string, string | undefined>>;

const errorResponseSchema = z.object({
  schemaVersion: z.number().int().positive(),
  data: z.object({ code: z.string(), message: z.string() }),
});

export type OperatorRequest<Data> = Readonly<{
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Absolute path on the target's site origin, without a query string. */
  path: string;
  /** Sent as JSON. */
  body?: unknown;
  /** An already serialized JSON body, such as a native entry resource upload. */
  serializedBody?: string;
  idempotencyKey?: string;
  /** Decodes the body of every status in `statuses`. */
  schema: z.ZodType<Data>;
  /** Statuses whose body is a result rather than an error (default 200). */
  statuses?: readonly number[];
}>;

export type OperatorResponse<Data> = Readonly<{ status: number; headers: Headers; data: Data }>;

export type OperatorClient = Readonly<{
  target: Target;
  origin: string;
  credential: Readonly<{ source: ResolvedCredential['source']; fingerprint: string }>;
  url(path: string): string;
  json<Data>(request: OperatorRequest<Data>): Promise<OperatorResponse<Data>>;
  /** A bodyless HEAD; returns the headers of a 200. */
  head(path: string): Promise<Headers>;
}>;

/** The target's operator token; blocks with the variable to set when there is none. */
export async function resolveOperatorCredential(target: Target, environment: Environment): Promise<ResolvedCredential> {
  const resolved = await resolveOperatorToken(target, environment);
  if (!resolved) {
    throw blocked(`No operator token for ${target}; set ${OPERATOR_TOKEN_VARIABLE} or run daoyuan auth login`, {
      missing: [OPERATOR_TOKEN_VARIABLE],
    });
  }
  return resolved;
}

async function serverError(response: Response): Promise<Readonly<{ code: string; text: string }> | null> {
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The error body only details a rejection already decided by its status; an unreadable or non-JSON body leaves the rejection naming the HTTP status, which is still the failure printed.
  const parsed = errorResponseSchema.safeParse(await response.json().catch(() => null));
  return parsed.success
    ? { code: parsed.data.data.code, text: `${parsed.data.data.code}: ${parsed.data.data.message}` }
    : null;
}

/** The parsed body, or null when it is not JSON; a body that cannot be read (network, abort) still rejects. */
async function readJsonBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

export function createOperatorClient(
  target: Target,
  credential: ResolvedCredential,
  signal: AbortSignal,
): OperatorClient {
  const origin = TARGET_SITE_ORIGINS[target];
  const url = (path: string) => new URL(path, origin).href;

  async function send(
    method: string,
    path: string,
    { body, serializedBody, idempotencyKey }: Pick<OperatorRequest<unknown>, 'body' | 'serializedBody' | 'idempotencyKey'> = {},
  ): Promise<Response> {
    const endpoint = url(path);
    try {
      return await fetch(endpoint, {
        method,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${credential.value}`,
          ...(idempotencyKey === undefined ? {} : { 'Idempotency-Key': idempotencyKey }),
          ...(body === undefined && serializedBody === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(serializedBody !== undefined ? { body: serializedBody } : body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: 'error',
        signal,
      });
    } catch (error) {
      throw failed(`Could not reach ${endpoint}`, { cause: error });
    }
  }

  async function rejection(method: string, path: string, response: Response): Promise<Error> {
    const error = await serverError(response);
    const answer = error?.text ?? `HTTP ${response.status}`;
    const operatorRoute = path === OPERATOR_ROUTE_ROOT || path.startsWith(`${OPERATOR_ROUTE_ROOT}/`);
    if (response.status === 401) {
      return blocked(`The ${target} server rejected the operator token (fingerprint ${credential.fingerprint}); run daoyuan auth login with the token configured for ${target}`);
    }
    if (response.status === 403 && (operatorRoute || error?.code === 'OPERATOR_PROFILE_FORBIDDEN')) {
      return blocked(`The ${target} operator Profile is not an active administrator (${answer}); fix DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID on the server`);
    }
    if (response.status === 403 && error?.code === 'FORBIDDEN') {
      return blocked(`The ${target} operator is not permitted to ${method} ${path} (${answer})`);
    }
    if (response.status === 404 && operatorRoute) {
      return blocked(`The operator route is not enabled on ${target}; the server needs DAOYUAN_WORKSHOP_OPERATOR_TOKEN and DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID`);
    }
    return failed(`${method} ${url(path)} answered ${answer}`);
  }

  return Object.freeze({
    target,
    origin,
    credential: Object.freeze({ source: credential.source, fingerprint: credential.fingerprint }),
    url,
    async json<Data>(request: OperatorRequest<Data>): Promise<OperatorResponse<Data>> {
      const method = request.method ?? 'GET';
      const response = await send(method, request.path, request);
      if (!(request.statuses ?? [200]).includes(response.status)) {
        throw await rejection(method, request.path, response);
      }
      const parsed = request.schema.safeParse(await readJsonBody(response).catch((error: unknown) => {
        throw failed(`Could not read the response of ${method} ${url(request.path)}`, { cause: error });
      }));
      if (!parsed.success) {
        throw failed(`${method} ${url(request.path)} returned an unrecognized response (HTTP ${response.status})`);
      }
      return { status: response.status, headers: response.headers, data: parsed.data };
    },
    async head(path: string): Promise<Headers> {
      const response = await send('HEAD', path);
      if (response.status !== 200) throw await rejection('HEAD', path, response);
      return response.headers;
    },
  });
}
