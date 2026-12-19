// `lib: ES2022` declares none of these members, so they are read structurally.
type ArrayBufferState = Readonly<{
  resizable?: unknown;
  detached?: unknown;
  transfer?: (newLength?: number) => ArrayBuffer;
}>;

/**
 * Whether `bytes` spans the whole of an ordinary, attached ArrayBuffer. Only
 * such a view can be transferred or released without touching other views.
 */
export function viewsWholeBuffer(bytes: Uint8Array): bytes is Uint8Array<ArrayBuffer> {
  const { buffer } = bytes;
  if (!(buffer instanceof ArrayBuffer)) return false;
  const { resizable, detached } = buffer as ArrayBufferState;
  return resizable !== true
    && detached !== true
    && bytes.byteOffset === 0
    && bytes.byteLength === buffer.byteLength;
}

/**
 * Frees the memory behind `bytes` now instead of at the next garbage
 * collection, by detaching its buffer. Call it only after the last read of a
 * buffer the caller exclusively owns; every view of it then reads as empty.
 * Borrowed subviews, shared memory and runtimes without
 * `ArrayBuffer.prototype.transfer` are left to the collector.
 */
export function releaseOwnedBytes(bytes: Uint8Array): void {
  if (!viewsWholeBuffer(bytes)) return;
  const { transfer } = bytes.buffer as ArrayBufferState;
  if (typeof transfer === 'function') transfer.call(bytes.buffer, 0);
}
