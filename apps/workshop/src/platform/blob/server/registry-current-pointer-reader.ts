import 'server-only';

export type WorkshopRegistryCurrentPointerReadOptions = Readonly<{
  signal: AbortSignal;
  maximumByteLength: number;
}>;

export type WorkshopRegistryCurrentPointerReaderPort = Readonly<{
  readFresh: (
    options: WorkshopRegistryCurrentPointerReadOptions,
  ) => Promise<Uint8Array | null>;
}>;

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Operation aborted', 'AbortError');
}

function settleWithinSignal<Value>(
  operation: Promise<Value>,
  signal: AbortSignal,
): Promise<Value> {
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise((resolve, reject) => {
    const abort = () => reject(abortReason(signal));
    signal.addEventListener('abort', abort, { once: true });
    void operation.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', abort);
        reject(error instanceof Error ? error : new TypeError('Registry pointer read failed'));
      },
    );
  });
}

/** Reads exact provider bytes with one size budget and caller-owned deadline. */
export async function readRegistryCurrentPointerStream(
  stream: ReadableStream<Uint8Array>,
  declaredByteLength: number,
  options: WorkshopRegistryCurrentPointerReadOptions,
): Promise<Uint8Array> {
  if (
    !Number.isSafeInteger(options.maximumByteLength)
    || options.maximumByteLength <= 0
    || !Number.isSafeInteger(declaredByteLength)
    || declaredByteLength <= 0
    || declaredByteLength > options.maximumByteLength
  ) {
    void stream.cancel().catch(() => undefined);
    throw new TypeError('Registry pointer byte length is invalid');
  }

  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const next = await settleWithinSignal(reader.read(), options.signal);
      if (next.done) break;
      byteLength += next.value.byteLength;
      if (byteLength > declaredByteLength) {
        throw new TypeError('Registry pointer byte length mismatch');
      }
      chunks.push(Uint8Array.from(next.value));
    }
    if (byteLength !== declaredByteLength) {
      throw new TypeError('Registry pointer byte length mismatch');
    }

    const bytes = new Uint8Array(byteLength);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  } catch (error) {
    void reader.cancel(error).catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}
