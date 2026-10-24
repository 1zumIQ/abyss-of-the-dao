import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';
import { serializeFailure, type SerializedFailure } from '@daoyuan/monitoring/failure-phase';

/**
 * How far the framework response had progressed when a failure was reported:
 * `pending` before the Response existed, `responded` once its status and
 * headers were handed to the runtime, `completed` after its body was drained
 * and `canceled` after the downstream consumer canceled the body.
 */
type WikiResponseStage = 'pending' | 'responded' | 'completed' | 'canceled';

type Lifecycle = {
  readonly startedAt: number;
  stage: WikiResponseStage;
  status?: number;
  cancellation?: Readonly<{ reason: unknown; afterMs: number }>;
};

type WikiResponseLifecycleFacts = Readonly<{
  responseStage: WikiResponseStage;
  responseStatus?: number;
  elapsedMs: number;
  /** Set once the downstream consumer canceled the body; an absent reason serializes as `undefined`. */
  cancelInitiator?: 'downstream';
  cancelReason?: SerializedFailure;
  cancelAfterMs?: number;
}>;

// React's Flight and Fizz renderers raise this when their stream is canceled without a reason.
const REASONLESS_RENDER_ABORT = 'The render was aborted by the server without a reason.';
// Only render streams can abort a React render when their consumer cancels them.
const RENDER_CONTENT_TYPE = /^\s*text\/(?:html|x-component)\b/iu;

const lifecycles = new AsyncLocalStorage<Lifecycle>();
// The runtime cancels the body outside any request's async context. Flight reports
// its abort synchronously inside that cancel call, so this identifies it. React 19.3
// Fizz reports it from work scheduled by that call, which inherits the request's
// context because the cancel runs inside it.
let cancelingLifecycle: Lifecycle | undefined;

function elapsed(lifecycle: Lifecycle): number {
  return Math.max(0, Math.round(performance.now() - lifecycle.startedAt));
}

function observeRenderBody(body: ReadableStream<Uint8Array>, lifecycle: Lifecycle): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const result = await reader.read();
      // Canceling settles a pending read as done; the body was canceled, not drained.
      if (lifecycle.stage === 'canceled') return;
      if (result.done) {
        lifecycle.stage = 'completed';
        controller.close();
      } else {
        controller.enqueue(result.value);
      }
    },
    cancel(reason) {
      lifecycle.stage = 'canceled';
      lifecycle.cancellation = { reason, afterMs: elapsed(lifecycle) };
      const previous = cancelingLifecycle;
      cancelingLifecycle = lifecycle;
      try {
        return lifecycles.run(lifecycle, () => reader.cancel(reason));
      } finally {
        cancelingLifecycle = previous;
      }
    },
  }, { highWaterMark: 0 });
}

/**
 * Runs one framework request so its request-error reports can state how far the
 * response had progressed and whether the downstream consumer canceled a render
 * stream. Other responses pass through unchanged.
 */
export async function runObservedWikiRequest(handle: () => Promise<Response>): Promise<Response> {
  const lifecycle: Lifecycle = { startedAt: performance.now(), stage: 'pending' };
  const response = await lifecycles.run(lifecycle, handle);
  lifecycle.stage = 'responded';
  lifecycle.status = response.status;
  if (response.body === null || !RENDER_CONTENT_TYPE.test(response.headers.get('Content-Type') ?? '')) {
    return response;
  }
  return new Response(observeRenderBody(response.body, lifecycle), response);
}

function currentLifecycle(): Lifecycle | undefined {
  return cancelingLifecycle ?? lifecycles.getStore();
}

/** The response progress of the request reporting a failure, when it ran observed. */
export function readWikiResponseLifecycle(): WikiResponseLifecycleFacts | undefined {
  const lifecycle = currentLifecycle();
  if (lifecycle === undefined) return undefined;
  const { cancellation } = lifecycle;
  return {
    responseStage: lifecycle.stage,
    ...(lifecycle.status === undefined ? {} : { responseStatus: lifecycle.status }),
    elapsedMs: elapsed(lifecycle),
    ...(cancellation === undefined ? {} : {
      cancelInitiator: 'downstream',
      cancelReason: serializeFailure(cancellation.reason),
      cancelAfterMs: cancellation.afterMs,
    }),
  };
}

/**
 * Whether `error` is the renderer's abort for a downstream cancel of this
 * request's render stream: the cancel reason itself, or React's reasonless
 * abort when the runtime canceled without a reason. Any other error, including
 * the same messages raised outside that cancel, remains a render failure.
 */
export function isDownstreamRenderCancellation(error: unknown): boolean {
  const lifecycle = currentLifecycle();
  if (lifecycle?.cancellation === undefined) return false;
  const { reason } = lifecycle.cancellation;
  if (reason !== undefined) return error === reason;
  return error instanceof Error && error.message === REASONLESS_RENDER_ABORT;
}
