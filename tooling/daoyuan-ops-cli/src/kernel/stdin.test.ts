import { PassThrough } from 'node:stream';

import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as TestClock from 'effect/testing/TestClock';

import { readSecretStdin } from './stdin';

const options = { maxBytes: 16, timeoutMs: 5_000 };

describe('readSecretStdin', () => {
  it.effect('reads a piped secret without its trailing newline', () => Effect.gen(function* () {
    const stdin = new PassThrough();
    stdin.end('secret-value\n');
    expect(yield* readSecretStdin(stdin, options)).toBe('secret-value');
  }));

  it.effect('refuses a terminal', () => Effect.gen(function* () {
    const error = yield* Effect.flip(readSecretStdin(Object.assign(new PassThrough(), { isTTY: true }), options));
    expect(error).toMatchObject({ _tag: 'SecretInputRejected', message: expect.stringContaining('terminal') });
  }));

  it.effect('refuses oversized input and releases the stream', () => Effect.gen(function* () {
    const oversized = new PassThrough();
    oversized.write('x'.repeat(32));
    const error = yield* Effect.flip(readSecretStdin(oversized, options));
    expect({ error, destroyed: oversized.destroyed })
      .toMatchObject({ error: { _tag: 'SecretInputRejected', message: expect.stringContaining('exceeds 16 bytes') }, destroyed: true });
  }));

  it.effect('times out on an idle pipe at the deadline and releases the stream', () => Effect.gen(function* () {
    const idle = new PassThrough();
    const reading = yield* Effect.forkChild(readSecretStdin(idle, options), { startImmediately: true });

    yield* TestClock.adjust(options.timeoutMs - 1);
    const early = reading.pollUnsafe();
    yield* TestClock.adjust(1);
    const error = yield* Effect.flip(Fiber.join(reading));

    expect(early).toBeUndefined();
    expect(error).toMatchObject({
      _tag: 'SecretInputTimedOut',
      waitedFor: 'secret input on stdin',
      message: 'Timed out reading secret input from stdin',
    });
    expect({ listeners: idle.listenerCount('data'), destroyed: idle.destroyed }).toEqual({ listeners: 0, destroyed: true });
  }));
});
