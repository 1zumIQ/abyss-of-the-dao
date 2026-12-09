/** Releases a rejected response without making its failure wait for transport cleanup. */
export function cancelResponseBodyBestEffort(response: Response, reason: unknown): void {
  try {
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- cleanup cannot replace the failure that rejected the response
    void response.body?.cancel(reason).catch(() => undefined);
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- cleanup cannot replace the failure that rejected the response
  } catch {}
}

/** Reads a browser Response without allocating beyond the protocol hard cap. */
export async function readRegistryResponseBytesWithinLimit(
  response: Response,
  maximumBytes: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1) {
    throw new TypeError('Registry response byte limit must be a positive safe integer');
  }
  const declaredLength = response.headers.get('content-length');
  let declaredBytes: number | undefined;
  try {
    if (declaredLength !== null) {
      if (!/^(?:0|[1-9][0-9]*)$/u.test(declaredLength)) {
        throw Object.assign(new TypeError('Registry response content length is invalid'), { maximumBytes });
      }
      const parsedLength = Number(declaredLength);
      if (Number.isSafeInteger(parsedLength)) declaredBytes = parsedLength;
      if (!Number.isSafeInteger(parsedLength) || parsedLength > maximumBytes) {
        throw Object.assign(new RangeError('Registry response exceeds its byte limit'), {
          maximumBytes,
          ...(declaredBytes === undefined ? {} : { declaredBytes }),
        });
      }
    }

    signal?.throwIfAborted();
  } catch (error) {
    cancelResponseBodyBestEffort(response, error);
    throw error;
  }
  if (response.body === null) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const result = await settleRegistryOperationBeforeAbort(
        reader.read(),
        signal,
      );
      if (result.done) break;
      const chunk = Uint8Array.from(result.value);
      byteLength += chunk.byteLength;
      if (byteLength > maximumBytes) {
        throw new RangeError('Registry response exceeds its byte limit');
      }
      chunks.push(chunk);
    }
  } catch (cause) {
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- the read's own failure is thrown below; a failed cancel adds nothing to it
    void reader.cancel(signal?.aborted ? signal.reason : cause).catch(() => undefined);
    throw Object.assign(new Error('Registry response body could not be read', { cause }), {
      maximumBytes,
      ...(declaredBytes === undefined ? {} : { declaredBytes }),
      bytesRead: byteLength,
    });
  } finally {
    try {
      reader.releaseLock();
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- an aborted pending read releases its lock after cancellation settles
    } catch {}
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
