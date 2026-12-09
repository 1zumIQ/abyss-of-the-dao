import { dpopTokenExchangeErrorCodec } from '@daoyuan/auth/contracts';
import {
  encodeOpeningDirectoryBridgeMessage,
  openingDirectoryBridgeMessageSchemaV1,
  openingDirectoryHttpErrorCodec,
  type OpeningDirectoryErrorCode,
  type OpeningDirectoryErrorEvidence,
} from '@daoyuan/domain/opening/bridge';
import { OPENING_DIRECTORY_MAX_BYTES } from '@daoyuan/domain/opening/directory';
import { readFailureIdHeader } from '@daoyuan/monitoring/failure-reference';

export class OpeningDirectoryBridgeError extends Error {
  constructor(
    readonly code: OpeningDirectoryErrorCode,
    readonly evidence: OpeningDirectoryErrorEvidence = { reason: 'response-body' },
    options?: ErrorOptions,
  ) {
    super(code, options); this.name = 'OpeningDirectoryBridgeError';
  }
}

// The server's correlation header; only a valid UUID crosses to the parent.
function failureIdOf(headers: Headers): string | undefined {
  return readFailureIdHeader(headers) ?? undefined;
}

function retryAfterSeconds(headers: Headers): number | undefined {
  const value = headers.get('retry-after');
  return value !== null && /^\d{1,5}$/u.test(value) ? Math.min(Number(value), 86_400) : undefined;
}

// Preview reads through the consumer credential exchange, which refuses a
// consumer the signed-in grant does not cover before Workshop answers.
function isConsumerAuthorizationDenial(body: string): boolean {
  const decoded = dpopTokenExchangeErrorCodec.safeDecodeJson(body);
  return decoded.success && decoded.data.data.error === 'consumer-not-authorized';
}

async function readUtf8Response(response: Response, maximumBytes: number): Promise<string> {
  if (response.body === null) throw new OpeningDirectoryBridgeError('invalid-directory');
  const length = response.headers.get('content-length');
  if (length !== null && (!/^\d+$/u.test(length) || Number(length) > maximumBytes)) {
    void response.body.cancel().catch(() => undefined);
    throw new OpeningDirectoryBridgeError('invalid-directory');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const decode = (bytes?: Uint8Array, stream = false) => {
    try { return decoder.decode(bytes, { stream }); }
    catch (cause) { throw new OpeningDirectoryBridgeError('invalid-directory', undefined, { cause }); }
  };
  const text: string[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      byteLength += result.value.byteLength;
      if (byteLength > maximumBytes) throw new OpeningDirectoryBridgeError('invalid-directory');
      text.push(decode(result.value, true));
    }
    text.push(decode());
    return text.join('');
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally { reader.releaseLock(); }
}

export async function fetchOpeningDirectory(signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<string> {
  const response = await fetcher('/workshop/api/registry/opening-directory', {
    credentials: 'same-origin', cache: 'no-store', signal,
  });
  if (!response.ok) {
    // A bare 403 never asks for another account: Production reads are public,
    // so only a structured denial below means access policy refused this read.
    let code: OpeningDirectoryErrorCode = response.status === 401 ? 'unauthenticated'
      : response.status === 409 ? 'incompatible' : 'unavailable';
    try {
      const body = await readUtf8Response(response, 4096);
      const decoded = openingDirectoryHttpErrorCodec.safeDecodeJson(body);
      if (decoded.success) code = decoded.data.data.code;
      else if (response.status === 403 && isConsumerAuthorizationDenial(body)) code = 'forbidden';
    } catch { /* A proxy response may have no bounded JSON error body. */ }
    const failureId = failureIdOf(response.headers);
    const retryAfter = retryAfterSeconds(response.headers);
    throw new OpeningDirectoryBridgeError(code, {
      reason: 'http-status', httpStatus: response.status,
      ...(failureId ? { failureId } : {}), ...(retryAfter === undefined ? {} : { retryAfterSeconds: retryAfter }),
    });
  }
  if (!response.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new OpeningDirectoryBridgeError('invalid-directory');
  }
  return readUtf8Response(response, OPENING_DIRECTORY_MAX_BYTES);
}

/** The same bounded read handshake serves the data page and its access gate. */
export function installOpeningDirectoryBridge(
  frame: Window,
  load: (signal: AbortSignal) => Promise<string> = fetchOpeningDirectory,
  accessError?: OpeningDirectoryErrorCode,
): () => void {
  if (frame.parent === frame) return () => undefined;
  let parentOrigin: string | null = null;
  let activeKey: string | null = null;
  let controller: AbortController | null = null;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  function onMessage(event: MessageEvent<unknown>) {
    if (disposed || event.source !== frame.parent) return;
    let origin: URL;
    try { origin = new URL(event.origin); } catch { return; }
    if (!['https:', 'http:'].includes(origin.protocol) || origin.origin !== event.origin
      || (parentOrigin !== null && parentOrigin !== event.origin)) return;
    const parsed = openingDirectoryBridgeMessageSchemaV1.safeParse(event.data);
    if (!parsed.success || parsed.data.data.type !== 'load') return;
    const { nonce, requestId } = parsed.data.data;
    const key = `${nonce}:${requestId}`;
    if (key === activeKey) return;
    parentOrigin ??= event.origin;
    activeKey = key;
    controller?.abort();
    if (timeout !== undefined) clearTimeout(timeout);
    const requestController = new AbortController();
    controller = requestController;
    const signal = requestController.signal;
    const respond = (data: Parameters<typeof encodeOpeningDirectoryBridgeMessage>[0]) => {
      if (!disposed && activeKey === key) frame.parent.postMessage(
        encodeOpeningDirectoryBridgeMessage(data), origin.origin,
      );
    };
    if (accessError) { respond({ type: 'error', nonce, requestId, code: accessError, reason: 'access-gate' }); return; }
    timeout = setTimeout(() => {
      requestController.abort();
      respond({ type: 'error', nonce, requestId, code: 'unavailable', reason: 'timeout' });
      if (activeKey === key) activeKey = null;
    }, 35_000);
    void load(signal).then((directoryBytes) => {
      respond({ type: 'result', nonce, requestId, directoryBytes });
    }).catch((error: unknown) => {
      // Only fixed codes and correlation cross to the parent; the error itself stays here.
      if (error instanceof OpeningDirectoryBridgeError) respond({ type: 'error', nonce, requestId, code: error.code, ...error.evidence });
      else respond({ type: 'error', nonce, requestId, code: 'unavailable', reason: 'transport' });
    }).finally(() => {
      if (activeKey === key && timeout !== undefined) clearTimeout(timeout);
    });
  }
  frame.addEventListener('message', onMessage);
  // This announces no identity, credentials or directory content. Subsequent
  // responses use the exact parent origin established by its load request.
  frame.parent.postMessage(encodeOpeningDirectoryBridgeMessage({ type: 'ready' }), '*');
  return () => {
    disposed = true;
    controller?.abort();
    if (timeout !== undefined) clearTimeout(timeout);
    frame.removeEventListener('message', onMessage);
  };
}
