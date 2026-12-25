import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import { OPERATOR_TOKEN_VARIABLE, resolveOperatorToken, type ResolvedCredential } from '@daoyuan/cli/credentials';
import { failureReferences } from '@daoyuan/cli/failure';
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
export const resolveOperatorCredential: (target: Target, environment: Environment, repositoryRoot?: string) => Promise<ResolvedCredential> = promiseFunction(
  Effect.fn('cli.operator.resolve-credential')(function* (target: Target, environment: Environment, repositoryRoot?: string) {
    const resolved = yield* portStep(() => resolveOperatorToken(target, environment, repositoryRoot));
    if (!resolved) {
      return yield* Effect.fail(blocked(`No operator token for ${target}; set ${OPERATOR_TOKEN_VARIABLE} or run daoyuan auth login`, {
        missing: [OPERATOR_TOKEN_VARIABLE],
      }));
    }
    return resolved;
  }),
);

function serverError(response: Response): Effect.Effect<Readonly<{ code: string; text: string }> | null> {
  return portStep(() => response.json() as Promise<unknown>).pipe(
    // The error body only details a rejection already decided by its status; an unreadable or non-JSON body leaves the rejection naming the HTTP status, which is still the failure printed.
    Effect.orElseSucceed((): unknown => null),
    Effect.map((body) => {
      const parsed = errorResponseSchema.safeParse(body);
      return parsed.success
        ? { code: parsed.data.data.code, text: `${parsed.data.data.code}: ${parsed.data.data.message}` }
        : null;
    }),
  );
}

export function createOperatorClient(
  target: Target,
  credential: ResolvedCredential,
  signal: AbortSignal,
): OperatorClient {
  const origin = TARGET_SITE_ORIGINS[target];
  const url = (path: string) => new URL(path, origin).href;

  function send(
    method: string,
    path: string,
    { body, serializedBody, idempotencyKey }: Pick<OperatorRequest<unknown>, 'body' | 'serializedBody' | 'idempotencyKey'> = {},
  ): Effect.Effect<Response, unknown> {
    const endpoint = url(path);
    return portStep(() => fetch(endpoint, {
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
    })).pipe(Effect.mapError((error) => failed(`Could not reach ${endpoint}`, { cause: error })));
  }

  const rejection = Effect.fn('cli.operator.rejection')(function* (method: string, path: string, response: Response) {
    const error = yield* serverError(response);
    const references = failureReferences(response.headers);
    const answer = `${error?.text ?? `HTTP ${response.status}`}${references}`;
    const operatorRoute = path === OPERATOR_ROUTE_ROOT || path.startsWith(`${OPERATOR_ROUTE_ROOT}/`);
    if (response.status === 401) {
      return blocked(`The ${target} server rejected the operator token (fingerprint ${credential.fingerprint}); run daoyuan auth login with the token configured for ${target}${references}`);
    }
    if (response.status === 403 && (operatorRoute || error?.code === 'OPERATOR_PROFILE_FORBIDDEN')) {
      return blocked(`The ${target} operator Profile is not an active administrator (${answer}); fix DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID on the server`);
    }
    if (response.status === 403 && error?.code === 'FORBIDDEN') {
      return blocked(`The ${target} operator is not permitted to ${method} ${path} (${answer})`);
    }
    if (response.status === 404 && operatorRoute) {
      return blocked(`The operator route is not enabled on ${target}; the server needs DAOYUAN_WORKSHOP_OPERATOR_TOKEN and DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID${references}`);
    }
    return failed(`${method} ${url(path)} answered ${answer}`);
  });

  function json<Data>(request: OperatorRequest<Data>): Promise<OperatorResponse<Data>> {
    return runPromise(Effect.gen(function* () {
      const method = request.method ?? 'GET';
      const response = yield* send(method, request.path, request);
      if (!(request.statuses ?? [200]).includes(response.status)) {
        return yield* Effect.fail(yield* rejection(method, request.path, response));
      }
      const body = yield* portStep(() => response.json() as Promise<unknown>).pipe(Effect.mapError((error) => failed(
        error instanceof SyntaxError
          ? `${method} ${url(request.path)} answered HTTP ${response.status} without JSON${failureReferences(response.headers)}`
          : `Could not read the response of ${method} ${url(request.path)}${failureReferences(response.headers)}`,
        { cause: error },
      )));
      const parsed = request.schema.safeParse(body);
      if (!parsed.success) {
        return yield* Effect.fail(failed(`${method} ${url(request.path)} returned an unrecognized response (HTTP ${response.status})${failureReferences(response.headers)}`, { cause: parsed.error }));
      }
      const result: OperatorResponse<Data> = { status: response.status, headers: response.headers, data: parsed.data };
      return result;
    }));
  }

  const head = promiseFunction(Effect.fn('cli.operator.head')(function* (path: string) {
    const response = yield* send('HEAD', path);
    if (response.status !== 200) return yield* Effect.fail(yield* rejection('HEAD', path, response));
    return response.headers;
  }));

  return Object.freeze({
    target,
    origin,
    credential: Object.freeze({ source: credential.source, fingerprint: credential.fingerprint }),
    url,
    json,
    head,
  });
}
