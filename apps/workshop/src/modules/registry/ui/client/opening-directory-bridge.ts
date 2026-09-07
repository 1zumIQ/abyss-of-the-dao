import {
  encodeOpeningDirectoryBridgeMessage,
  openingDirectoryBridgeMessageSchemaV1,
  openingDirectoryHttpErrorCodec,
  type OpeningDirectoryErrorCode,
} from '@daoyuan/catalog/opening/bridge';
import { OPENING_DIRECTORY_MAX_BYTES } from '@daoyuan/catalog/opening/directory';

export class OpeningDirectoryBridgeError extends Error {
  constructor(readonly code: OpeningDirectoryErrorCode) {
    super(code); this.name = 'OpeningDirectoryBridgeError';
  }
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
    catch { throw new OpeningDirectoryBridgeError('invalid-directory'); }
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

export async function fetchOpeningDirectory(signal: AbortSignal): Promise<string> {
  const response = await fetch('/workshop/api/registry/opening-directory', {
    credentials: 'same-origin', cache: 'no-store', signal,
  });
  if (!response.ok) {
    let code: OpeningDirectoryErrorCode = response.status === 401 ? 'unauthenticated'
      : response.status === 403 ? 'forbidden'
        : response.status === 409 ? 'incompatible' : 'unavailable';
    try {
      const decoded = openingDirectoryHttpErrorCodec.safeDecodeJson(await readUtf8Response(response, 4096));
      if (decoded.success) code = decoded.data.data.code;
    } catch { /* A proxy response may have no bounded JSON error body. */ }
    throw new OpeningDirectoryBridgeError(code);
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
    if (accessError) { respond({ type: 'error', nonce, requestId, code: accessError }); return; }
    timeout = setTimeout(() => {
      requestController.abort();
      respond({ type: 'error', nonce, requestId, code: 'unavailable' });
      if (activeKey === key) activeKey = null;
    }, 35_000);
    void load(signal).then((directoryBytes) => {
      respond({ type: 'result', nonce, requestId, directoryBytes });
    }).catch((error: unknown) => {
      const code = error instanceof OpeningDirectoryBridgeError ? error.code : 'unavailable';
      respond({ type: 'error', nonce, requestId, code });
      if (!disposed && activeKey === key && !accessError
        && (code === 'unauthenticated' || code === 'forbidden')) {
        // The API can lose access after this data page was loaded. Re-enter
        // the existing proxy gate so its actual login UI becomes visible.
        frame.location.reload();
      }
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
