import { PassThrough } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { readSecretStdin } from './stdin';

const options = { maxBytes: 16, timeoutMs: 50 };

describe('readSecretStdin', () => {
  it('reads a piped secret without its trailing newline', async () => {
    const stdin = new PassThrough();
    stdin.end('secret-value\n');
    await expect(readSecretStdin(stdin, options)).resolves.toBe('secret-value');
  });

  it('refuses terminals, oversized input and idle pipes, and releases the stream', async () => {
    await expect(readSecretStdin(Object.assign(new PassThrough(), { isTTY: true }), options)).rejects.toThrow('terminal');

    const oversized = new PassThrough();
    oversized.write('x'.repeat(32));
    await expect(readSecretStdin(oversized, options)).rejects.toThrow('exceeds 16 bytes');
    expect(oversized.destroyed).toBe(true);

    const idle = new PassThrough();
    await expect(readSecretStdin(idle, options)).rejects.toThrow('Timed out');
    expect(idle.listenerCount('data')).toBe(0);
    expect(idle.destroyed).toBe(true);
  });
});
