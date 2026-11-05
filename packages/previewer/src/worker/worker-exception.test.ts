/** @vitest-environment jsdom */

import { describe, expect, it } from 'vitest';

import {
  projectWorkshopWorkerException,
  readWorkshopWorkerErrorEvent,
  restoreWorkshopWorkerException,
  workshopWorkerExceptionSchemaV1,
  WorkshopWorkerUncaughtError,
} from './worker-exception';

class LocalFailure extends Error {
  constructor(message: string, options?: ErrorOptions, readonly subject = { packageId: 'dlc:daoyuan.private' }) {
    super(message, options);
    this.name = 'LocalFailure';
  }
}

/** What the receiving realm decodes after `postMessage`. */
function delivered(error: Error) {
  return workshopWorkerExceptionSchemaV1.parse(structuredClone(projectWorkshopWorkerException(error)));
}

describe('Local Preview Worker exception text', () => {
  it('keeps the class names, messages, stacks and causes that native clone drops', () => {
    const inner = new RangeError('Entry index out of range');
    const error = new LocalFailure('Detail projection failed', { cause: new TypeError('Invalid entry', { cause: inner }) });

    // A native clone keeps neither the class name nor the error's own fields.
    expect(structuredClone(error)).toMatchObject({ name: 'Error' });
    expect(Reflect.get(structuredClone(error), 'subject')).toBeUndefined();

    const restored = restoreWorkshopWorkerException(delivered(error));
    expect(restored).toBeInstanceOf(Error);
    expect(restored).toMatchObject({
      name: 'LocalFailure',
      message: 'Detail projection failed',
      stack: error.stack,
      cause: {
        name: 'TypeError',
        message: 'Invalid entry',
        cause: { name: 'RangeError', message: inner.message, stack: inner.stack },
      },
    });
    expect(Object.getOwnPropertyDescriptor(restored, 'cause')?.value).toBeInstanceOf(Error);
    // Own fields are not copied; required facts travel as explicit reply fields.
    expect(Reflect.get(restored, 'subject')).toBeUndefined();
  });

  it('crosses even when a cause cannot be cloned, without copying object content', () => {
    const privateContent = 'worker-cause-content-test-sentinel';
    const error = new Error('Plan projection failed', {
      cause: { privateTitle: privateContent, read() { return privateContent; } },
    });
    expect(() => structuredClone(error)).toThrow(expect.objectContaining({ name: 'DataCloneError' }));

    const exception = delivered(error);
    expect(exception.causes).toEqual([{ name: 'Object', message: '' }]);
    expect(JSON.stringify(exception)).not.toContain(privateContent);
  });

  it('keeps a primitive cause as text and leaves a missing stack missing', () => {
    const exception = delivered(new Error('Worker failed', { cause: 'Uncaught TypeError: boom' }));
    expect(exception.causes).toEqual([{ name: 'string', message: 'Uncaught TypeError: boom' }]);

    const restored = restoreWorkshopWorkerException(exception);
    // The receiving realm's stack would misplace the cause.
    expect(Reflect.get(restored, 'cause')).toMatchObject({ name: 'string', stack: undefined });
  });

  it('states omitted causes and truncated text instead of presenting them as complete', () => {
    let error = new Error('cause 8');
    for (let depth = 7; depth >= 0; depth -= 1) error = new Error(`cause ${depth}`, { cause: error });
    const bounded = delivered(error);
    expect(bounded.causes.map(({ message }) => message))
      .toEqual(['cause 1', 'cause 2', 'cause 3', 'cause 4', 'cause 5']);
    expect(bounded.omittedCauseCount).toBe(3);
    expect(restoreWorkshopWorkerException(bounded)).toMatchObject({ omittedCauseCount: 3 });

    const long = delivered(new Error('x'.repeat(20_000)));
    expect(long.message).toMatch(/^x{16384}\.\.\. \(20000 characters\)$/u);
  });

  it('ends a cyclic cause chain at the repeated error', () => {
    const first = new Error('first');
    const second = new Error('second', { cause: first });
    Object.defineProperty(first, 'cause', { value: second });
    expect(delivered(first)).toMatchObject({
      causes: [{ message: 'second' }],
      omittedCauseCount: 0,
    });
  });

  it('keeps previously omitted causes when a restored exception crosses another Worker boundary', () => {
    let error = new Error('cause 8');
    for (let depth = 7; depth >= 0; depth -= 1) error = new Error(`cause ${depth}`, { cause: error });
    const firstReply = delivered(error);
    expect(firstReply.omittedCauseCount).toBe(3);

    const restored = restoreWorkshopWorkerException(firstReply);
    expect(delivered(restored).omittedCauseCount).toBe(3);
    const forwarded = delivered(new Error('Preview Worker wrapper', { cause: restored }));
    expect(forwarded.omittedCauseCount).toBe(4);
  });
});

describe('Worker error events', () => {
  it('reads an uncaught Worker exception as a runtime failure with its message and location', () => {
    // Browsers set `error` to null on the Worker object's event.
    const { stage, cause } = readWorkshopWorkerErrorEvent(new ErrorEvent('error', {
      message: 'Uncaught TypeError: runtime boom',
      filename: 'https://daoyuan.example/assets/preview-worker-abc.js',
      lineno: 12,
      colno: 7,
    }));
    expect(stage).toBe('worker-runtime');
    expect(cause).toBeInstanceOf(WorkshopWorkerUncaughtError);
    expect(cause).toMatchObject({
      message: 'Uncaught TypeError: runtime boom',
      filename: 'https://daoyuan.example/assets/preview-worker-abc.js',
      lineno: 12,
      colno: 7,
    });
  });

  it('reads a plain error event as a script that could not be loaded', () => {
    expect(readWorkshopWorkerErrorEvent(new Event('error'))).toEqual({ stage: 'worker-load' });
  });
});
