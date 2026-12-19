import { afterEach, describe, expect, it } from 'vitest';

import { releaseOwnedBytes, viewsWholeBuffer } from '@daoyuan/schema/owned-bytes';

type TransferDescriptor = PropertyDescriptor | undefined;

describe('owned bytes', () => {
  let transfer: TransferDescriptor;

  afterEach(() => {
    if (transfer) Object.defineProperty(ArrayBuffer.prototype, 'transfer', transfer);
    transfer = undefined;
  });

  it('recognizes only a view of a whole ordinary attached buffer', () => {
    const whole = new Uint8Array(8);
    // `lib: ES2022` does not declare resizable buffers.
    const Resizable = ArrayBuffer as unknown as new (length: number, options: { maxByteLength: number }) => ArrayBuffer;
    const resizable = new Uint8Array(new Resizable(8, { maxByteLength: 16 }));
    const detached = new Uint8Array(8);
    structuredClone(detached.buffer, { transfer: [detached.buffer] });

    expect(viewsWholeBuffer(whole)).toBe(true);
    expect(viewsWholeBuffer(whole.subarray(1))).toBe(false);
    expect(viewsWholeBuffer(whole.subarray(0, 7))).toBe(false);
    expect(viewsWholeBuffer(new Uint8Array(new SharedArrayBuffer(8)))).toBe(false);
    expect(viewsWholeBuffer(resizable)).toBe(false);
    expect(viewsWholeBuffer(detached)).toBe(false);
  });

  it('frees a whole owned buffer at once and leaves borrowed views to the collector', () => {
    const owned = new Uint8Array([1, 2, 3]);
    const view = new Uint8Array(owned.buffer);
    releaseOwnedBytes(owned);
    expect([owned.byteLength, view.byteLength]).toEqual([0, 0]);
    // A second release of the same bytes is a no-op.
    releaseOwnedBytes(owned);

    const borrowedFrom = new Uint8Array([1, 2, 3]);
    releaseOwnedBytes(borrowedFrom.subarray(1));
    expect(borrowedFrom).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('keeps the bytes where the runtime cannot transfer a buffer', () => {
    transfer = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'transfer');
    Object.defineProperty(ArrayBuffer.prototype, 'transfer', { configurable: true, value: undefined });
    const owned = new Uint8Array([1, 2, 3]);
    releaseOwnedBytes(owned);
    expect(owned).toEqual(new Uint8Array([1, 2, 3]));
  });
});
