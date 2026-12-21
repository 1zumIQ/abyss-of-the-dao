import * as Effect from 'effect/Effect';
import { z } from 'zod';

import { portStep } from '@daoyuan/effect-kit/ports';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import {
  sanitizedWorkshopErrorSchema,
  type SanitizedWorkshopError,
} from '@daoyuan/workshop-observability/failure/contract';

export type WorkshopCloudflareQueueSendOptions = Readonly<{
  delaySeconds?: number;
}>;

const configurationSchema = z.strictObject({
  accountId: z.string().regex(/^[a-f0-9]{32}$/u),
  apiToken: z.string()
    .min(1)
    .max(65_536)
    .refine(value => !value.includes('\0')),
});
const queueResourceIdSchema = z.string()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9_-]+$/u);
const queueNameSchema = z.string()
  .min(1)
  .max(63)
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/u);
const queueListResponseSchema = z.looseObject({
  success: z.literal(true),
  result: z.array(z.looseObject({
    queue_id: queueResourceIdSchema,
    queue_name: queueNameSchema,
  })),
  result_info: z.looseObject({
    page: z.number().int().positive().optional(),
    total_pages: z.number().int().positive().optional(),
  }).optional(),
});
const queuePushResponseSchema = z.looseObject({ success: z.literal(true) });
/** One Cloudflare API exchange, its response body included. */
const REQUEST_TIMEOUT_MS = 30_000;

type WorkshopCloudflareQueueApiConfiguration = z.output<
  typeof configurationSchema
>;

const errorMessages = Object.freeze({
  QUEUE_CONFIGURATION_INVALID: 'Cloudflare Queue configuration is invalid',
  QUEUE_INVENTORY_REQUEST_FAILED: 'Cloudflare Queue API request failed',
  QUEUE_INVENTORY_RESPONSE_INVALID: 'Cloudflare Queue inventory is invalid',
  QUEUE_INVENTORY_UNAVAILABLE: 'Cloudflare Queue is unavailable',
  QUEUE_PUSH_FORBIDDEN: 'Cloudflare Queue API request failed',
  QUEUE_PUSH_REQUEST_FAILED: 'Cloudflare Queue API request failed',
  QUEUE_PUSH_RESPONSE_INVALID: 'Cloudflare Queue response is invalid',
} as const);
type QueueApiErrorCode = keyof typeof errorMessages;
type QueueApiErrorPhase = 'configuration' | 'inventory' | 'push';

const unknownQueueFailure = Object.freeze({
  kind: 'UnknownFailure',
} satisfies SanitizedWorkshopError);
const errorIdentities = new WeakSet<object>();
const errorProjections = new WeakMap<object, SanitizedWorkshopError>();

class WorkshopCloudflareQueueApiError extends Error {
  constructor(
    code: QueueApiErrorCode,
    phase: QueueApiErrorPhase,
    providerStatus?: number,
    message?: string,
    options?: ErrorOptions,
  ) {
    super(message ?? errorMessages[code], options);
    this.name = 'WorkshopCloudflareQueueApiError';
    errorIdentities.add(this);
    const projection = sanitizedWorkshopErrorSchema.safeParse({
      kind: 'WorkshopCloudflareQueueApiError',
      code,
      phase,
      ...(providerStatus === undefined ? {} : { providerStatus }),
    });
    errorProjections.set(
      this,
      projection.success ? Object.freeze(projection.data) : unknownQueueFailure,
    );
  }
}

/** A typed Queue failure; `options.cause` keeps the original in process, outside the sanitized projection. */
function queueApiError(
  code: QueueApiErrorCode,
  phase: QueueApiErrorPhase,
  providerStatus?: number,
  options?: ErrorOptions,
): WorkshopCloudflareQueueApiError {
  return new WorkshopCloudflareQueueApiError(
    code,
    phase,
    providerStatus,
    undefined,
    options,
  );
}

export function projectWorkshopCloudflareQueueApiFailure(
  error: unknown,
): SanitizedWorkshopError {
  try {
    if (
      typeof error !== 'object'
      || error === null
      || !errorIdentities.has(error)
    ) return unknownQueueFailure;
    return errorProjections.get(error) ?? unknownQueueFailure;
  } catch {
    return unknownQueueFailure;
  }
}

function parseConfiguration(
  input: WorkshopCloudflareQueueApiConfiguration,
): WorkshopCloudflareQueueApiConfiguration {
  const parsed = configurationSchema.safeParse(input);
  if (!parsed.success) {
    throw queueApiError('QUEUE_CONFIGURATION_INVALID', 'configuration');
  }
  return parsed.data;
}

/**
 * One exchange under a deadline on the runner's clock, from sending the
 * request to reading its body: when the deadline passes, the request's signal
 * aborts the fetch or the stalled body, and the caller sees what the platform
 * timeout gave: the phase's request failure before the response arrived, its
 * invalid-response failure while the body was being read.
 */
function cloudflareApiJson(
  url: URL,
  init: RequestInit,
  apiToken: string,
  phase: 'inventory' | 'push',
  fetchImplementation: typeof fetch,
): Effect.Effect<Readonly<{ data: unknown; providerStatus: number }>, unknown> {
  const requestFailed = (options?: ErrorOptions) => queueApiError(
    phase === 'inventory'
      ? 'QUEUE_INVENTORY_REQUEST_FAILED'
      : 'QUEUE_PUSH_REQUEST_FAILED',
    phase,
    undefined,
    options,
  );
  const progress: { responseStatus?: number } = {};
  const exchange = Effect.suspend(() => {
    // One signal for the request and its body, aborted when the deadline interrupts either.
    const controller = new AbortController();
    return readCloudflareApiJson(url, init, apiToken, phase, fetchImplementation, controller.signal, requestFailed, progress)
      .pipe(Effect.onInterrupt(() => Effect.sync(() => { controller.abort(); })));
  });
  return exchange.pipe(Effect.timeoutOrElse({
    duration: REQUEST_TIMEOUT_MS,
    orElse: () => Effect.fail(progress.responseStatus === undefined
      ? requestFailed()
      : responseInvalid(phase, progress.responseStatus)),
  }));
}

function readCloudflareApiJson(
  url: URL,
  init: RequestInit,
  apiToken: string,
  phase: 'inventory' | 'push',
  fetchImplementation: typeof fetch,
  signal: AbortSignal,
  requestFailed: (options?: ErrorOptions) => WorkshopCloudflareQueueApiError,
  progress: { responseStatus?: number },
): Effect.Effect<Readonly<{ data: unknown; providerStatus: number }>, WorkshopCloudflareQueueApiError> {
  return Effect.gen(function* () {
    const response = yield* portStep(() => {
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${apiToken}`);
      return fetchImplementation(url, {
        ...init,
        // workerd refuses `redirect: 'error'` without the fetch_redirect_error
        // compatibility flag; a 3xx answered here is not ok and fails below.
        redirect: 'manual',
        headers,
        signal,
      });
    }).pipe(Effect.mapError((cause) => requestFailed({ cause })));
    if (!response.ok || response.redirected) {
      return yield* Effect.fail(queueApiError(
        phase === 'push' && (response.status === 401 || response.status === 403)
          ? 'QUEUE_PUSH_FORBIDDEN'
          : phase === 'inventory'
            ? 'QUEUE_INVENTORY_REQUEST_FAILED'
            : 'QUEUE_PUSH_REQUEST_FAILED',
        phase,
        response.status,
      ));
    }
    progress.responseStatus = response.status;
    const data = yield* portStep((): Promise<unknown> => response.json())
      .pipe(Effect.mapError((cause) => responseInvalid(phase, response.status, { cause })));
    return Object.freeze({ data, providerStatus: response.status });
  });
}

function responseInvalid(
  phase: 'inventory' | 'push',
  providerStatus: number,
  options?: ErrorOptions,
): WorkshopCloudflareQueueApiError {
  return queueApiError(
    phase === 'inventory'
      ? 'QUEUE_INVENTORY_RESPONSE_INVALID'
      : 'QUEUE_PUSH_RESPONSE_INVALID',
    phase,
    providerStatus,
    options,
  );
}

export function resolveWorkshopCloudflareQueueId(
  configurationInput: WorkshopCloudflareQueueApiConfiguration,
  queueNameInput: string,
  fetchImplementation: typeof fetch = fetch,
  runner: EffectRunner = liveRunner,
): Promise<string> {
  return runPromise(resolveQueueId(configurationInput, queueNameInput, fetchImplementation), { runner });
}

const resolveQueueId = Effect.fn('workshop.cloudflare-queue.resolve-id')(function* (
  configurationInput: WorkshopCloudflareQueueApiConfiguration,
  queueNameInput: string,
  fetchImplementation: typeof fetch,
) {
  const configuration = parseConfiguration(configurationInput);
  const queueName = queueNameSchema.parse(queueNameInput);
  const url = new URL(
    `https://api.cloudflare.com/client/v4/accounts/${configuration.accountId}/queues`,
  );
  url.searchParams.set('per_page', '1000');
  const response = yield* cloudflareApiJson(
    url,
    { method: 'GET' },
    configuration.apiToken,
    'inventory',
    fetchImplementation,
  );
  const parsed = queueListResponseSchema.safeParse(response.data);
  if (!parsed.success) {
    return yield* Effect.fail(queueApiError(
      'QUEUE_INVENTORY_RESPONSE_INVALID',
      'inventory',
      response.providerStatus,
    ));
  }
  const matches = parsed.data.result.filter(
    queue => queue.queue_name === queueName,
  );
  if (
    matches.length !== 1
    || (parsed.data.result_info?.page !== undefined
      && parsed.data.result_info.page !== 1)
    || (parsed.data.result_info?.total_pages !== undefined
      && parsed.data.result_info.total_pages !== 1)
  ) {
    return yield* Effect.fail(queueApiError(
      'QUEUE_INVENTORY_UNAVAILABLE',
      'inventory',
      response.providerStatus,
    ));
  }
  return matches[0]!.queue_id;
});

export function pushWorkshopCloudflareQueueMessage(
  configurationInput: WorkshopCloudflareQueueApiConfiguration,
  queueIdInput: string,
  payload: unknown,
  options: WorkshopCloudflareQueueSendOptions = {},
  fetchImplementation: typeof fetch = fetch,
  runner: EffectRunner = liveRunner,
): Promise<void> {
  return runPromise(pushQueueMessage(configurationInput, queueIdInput, payload, options, fetchImplementation), { runner });
}

const pushQueueMessage = Effect.fn('workshop.cloudflare-queue.push')(function* (
  configurationInput: WorkshopCloudflareQueueApiConfiguration,
  queueIdInput: string,
  payload: unknown,
  options: WorkshopCloudflareQueueSendOptions,
  fetchImplementation: typeof fetch,
) {
  const configuration = parseConfiguration(configurationInput);
  const queueId = queueResourceIdSchema.parse(queueIdInput);
  const url = new URL(
    `https://api.cloudflare.com/client/v4/accounts/${configuration.accountId}`
      + `/queues/${queueId}/messages`,
  );
  const response = yield* cloudflareApiJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      body: payload,
      content_type: 'json',
      ...(options.delaySeconds === undefined
        ? {}
        : { delay_seconds: options.delaySeconds }),
    }),
  }, configuration.apiToken, 'push', fetchImplementation);
  if (!queuePushResponseSchema.safeParse(response.data).success) {
    return yield* Effect.fail(queueApiError(
      'QUEUE_PUSH_RESPONSE_INVALID',
      'push',
      response.providerStatus,
    ));
  }
});

export function sendWorkshopCloudflareQueueMessage(
  configuration: WorkshopCloudflareQueueApiConfiguration,
  queueName: string,
  payload: unknown,
  options: WorkshopCloudflareQueueSendOptions = {},
  fetchImplementation: typeof fetch = fetch,
  runner: EffectRunner = liveRunner,
): Promise<void> {
  return runPromise(Effect.gen(function* () {
    const queueId = yield* resolveQueueId(configuration, queueName, fetchImplementation);
    yield* pushQueueMessage(configuration, queueId, payload, options, fetchImplementation);
  }), { runner });
}
