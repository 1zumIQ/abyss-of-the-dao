/** Releases a rejected response without making its failure wait for transport cleanup. */
export function cancelResponseBodyBestEffort(response: Response, reason: unknown): void {
  try {
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- cleanup cannot replace the failure that rejected the response
    void response.body?.cancel(reason).catch(() => undefined);
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- cleanup cannot replace the failure that rejected the response
  } catch {}
}

/**
 * Why a Registry body was not read. An interrupted transfer says nothing about
 * the content; the other reasons reject what the server sent.
 */
export class RegistryResponseReadError extends Error {
  readonly _tag = 'RegistryResponseReadError' as const;
  readonly maximumBytes: number;
  declare readonly declaredBytes?: number;
  declare readonly bytesRead?: number;

  constructor(
    readonly reason: 'response-interrupted' | 'response-oversized' | 'content-length-invalid',
    evidence: Readonly<{
      maximumBytes: number;
      declaredBytes?: number | undefined;
      bytesRead?: number | undefined;
    }>,
    options?: ErrorOptions,
  ) {
    super('Registry response body could not be read', options);
    this.name = 'RegistryResponseReadError';
    this.maximumBytes = evidence.maximumBytes;
    if (evidence.declaredBytes !== undefined) this.declaredBytes = evidence.declaredBytes;
    if (evidence.bytesRead !== undefined) this.bytesRead = evidence.bytesRead;
  }
}

/**
 * Whether the declared length counts the bytes a reader sees. An encoded body
 * declares its compressed length, and a cross-origin response does not reveal
 * its encoding, so there only a length equal to the signed one is evidence.
 */
function declaredLengthApplies(response: Response, declaredBytes: number, signedBytes: number | undefined): boolean {
  if (declaredBytes === signedBytes) return true;
  const encoding = response.headers.get('content-encoding')?.trim().toLowerCase() ?? '';
  return response.type !== 'cors' && (encoding === '' || encoding === 'identity');
}

/** Reads a browser Response without allocating beyond the protocol hard cap. */
export async function readRegistryResponseBytesWithinLimit(
  response: Response,
  maximumBytes: number,
  signal?: AbortSignal,
  /** The body's length in the signed descriptor, when one names it. */
  signedBytes?: number,
): Promise<Uint8Array> {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1) {
    throw new TypeError('Registry response byte limit must be a positive safe integer');
  }
  const declaredLength = response.headers.get('content-length');
  let declaredBytes: number | undefined;
  try {
    if (declaredLength !== null) {
      if (!/^(?:0|[1-9][0-9]*)$/u.test(declaredLength)) {
        throw new RegistryResponseReadError('content-length-invalid', { maximumBytes });
      }
      const parsedLength = Number(declaredLength);
      if (Number.isSafeInteger(parsedLength)) declaredBytes = parsedLength;
      if (!Number.isSafeInteger(parsedLength) || parsedLength > maximumBytes) {
        throw new RegistryResponseReadError('response-oversized', { maximumBytes, declaredBytes });
      }
    }

    signal?.throwIfAborted();
  } catch (error) {
    cancelResponseBodyBestEffort(response, error);
    throw error;
  }
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  const reader = response.body?.getReader();
  try {
    while (reader !== undefined) {
      const result = await settleRegistryOperationBeforeAbort(
        reader.read(),
        signal,
      );
      if (result.done) break;
      const chunk = Uint8Array.from(result.value);
      byteLength += chunk.byteLength;
      if (byteLength > maximumBytes) {
        throw new RegistryResponseReadError('response-oversized', { maximumBytes, declaredBytes, bytesRead: byteLength });
      }
      chunks.push(chunk);
    }
  } catch (cause) {
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- the read's own failure is thrown below; a failed cancel adds nothing to it
    void reader?.cancel(signal?.aborted ? signal.reason : cause).catch(() => undefined);
    throw cause instanceof RegistryResponseReadError
      ? cause
      : new RegistryResponseReadError('response-interrupted', { maximumBytes, declaredBytes, bytesRead: byteLength }, { cause });
  } finally {
    try {
      reader?.releaseLock();
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- an aborted pending read releases its lock after cancellation settles
    } catch {}
  }

  // Some transports end a dropped body as if it were complete.
  if (declaredBytes !== undefined && byteLength < declaredBytes && declaredLengthApplies(response, declaredBytes, signedBytes)) {
    throw new RegistryResponseReadError('response-interrupted', { maximumBytes, declaredBytes, bytesRead: byteLength });
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export function settleRegistryOperationBeforeAbort<Output>(
  operation: Promise<Output>,
  signal?: AbortSignal,
): Promise<Output> {
  if (!signal) return operation;
  if (signal.aborted) return Promise.reject(registryAbortError(signal));

  return new Promise<Output>((resolve, reject) => {
    const abort = () => reject(registryAbortError(signal));
    signal.addEventListener('abort', abort, { once: true });
    operation.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', abort);
        reject(error instanceof Error
          ? error
          : new Error('Registry operation failed'));
      },
    );
  });
}

function registryAbortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Registry operation aborted', 'AbortError');
}
