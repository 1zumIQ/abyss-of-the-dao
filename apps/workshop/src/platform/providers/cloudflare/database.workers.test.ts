import { Duplex } from 'node:stream';

import { Client } from 'pg';
import { env } from 'cloudflare:workers';
import { DrizzleQueryError, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { createWorkshopDatabaseExecutor } from '@daoyuan/database/workshop/server';

import {
  createCloudflareWorkshopDatabaseSessionFactory,
  resolveWorkshopDatabaseCacheNamespace,
} from './database';

function backendMessage(type: string, body = '') {
  const payload = new TextEncoder().encode(body);
  const message = new Uint8Array(5 + payload.length);
  message[0] = type.charCodeAt(0);
  new DataView(message.buffer).setInt32(1, 4 + payload.length);
  message.set(payload, 5);
  return message;
}

/**
 * A Hyperdrive socket that answers the first `answered` frontend messages (the
 * handshake, then simple queries) and then goes silent without closing, as a
 * severed egress connection did on Preview.
 */
class SilentHyperdriveSocket extends Duplex {
  #messages = 0;

  constructor(private readonly answered: number) {
    super();
  }

  connect() {
    queueMicrotask(() => this.emit('connect'));
    return this;
  }

  setNoDelay() {}
  ref() {}
  unref() {}

  override _read() {}

  override _write(_chunk: Uint8Array, _encoding: string, callback: () => void) {
    this.#messages += 1;
    if (this.#messages <= this.answered) {
      this.push(this.#messages === 1
        ? Buffer.concat([backendMessage('R', '\0\0\0\0'), backendMessage('Z', 'I')])
        : Buffer.concat([backendMessage('C', 'BEGIN\0'), backendMessage('Z', 'T')]));
    }
    callback();
  }
}

function createClientDouble() {
  return Object.assign(Object.create(Client.prototype) as Client, {
    connect: vi.fn<() => Promise<void>>().mockResolvedValue(),
    end: vi.fn<() => Promise<void>>().mockResolvedValue(),
  });
}

describe('Cloudflare Workshop database sessions', () => {
  it('keeps catalog reuse independent of generated Hyperdrive connection credentials', () => {
    const previous = Object.getOwnPropertyDescriptor(env, 'WORKSHOP_DATABASE');
    try {
      const binding = {
        get connectionString(): string {
          throw new Error('Generated connection credentials must not identify catalog content');
        },
      };
      Object.defineProperty(env, 'WORKSHOP_DATABASE', { configurable: true, value: binding });
      const first = resolveWorkshopDatabaseCacheNamespace({ DAOYUAN_ENVIRONMENT: 'preview' });

      Object.defineProperty(env, 'WORKSHOP_DATABASE', {
        configurable: true, value: { connectionString: 'postgresql://rotated:credentials@different.hyperdrive.local/database' },
      });

      expect(resolveWorkshopDatabaseCacheNamespace({ DAOYUAN_ENVIRONMENT: 'preview' })).toBe(first);
      expect(resolveWorkshopDatabaseCacheNamespace({ DAOYUAN_ENVIRONMENT: 'production' })).not.toBe(first);
    } finally {
      if (previous) Object.defineProperty(env, 'WORKSHOP_DATABASE', previous);
      else Reflect.deleteProperty(env, 'WORKSHOP_DATABASE');
    }
  });

  it('creates and connects one Client per invocation without ending it', async () => {
    const clients = [createClientDouble(), createClientDouble()];
    let nextClient = 0;
    const createClient = vi.fn(() => clients[nextClient++]);
    const openSession = createCloudflareWorkshopDatabaseSessionFactory(
      () => ({ connectionString: 'postgresql://hyperdrive.local/workshop' } as Hyperdrive),
      createClient,
    );

    const first = await openSession({ DAOYUAN_ENVIRONMENT: 'preview' });
    await first.close();
    const second = await openSession({ DAOYUAN_ENVIRONMENT: 'preview' });
    await second.close();

    expect(createClient).toHaveBeenCalledTimes(2);
    expect(createClient).toHaveBeenNthCalledWith(1, expect.objectContaining({
      connectionString: 'postgresql://hyperdrive.local/workshop',
    }));
    expect(clients[0]?.connect).toHaveBeenCalledOnce();
    expect(clients[1]?.connect).toHaveBeenCalledOnce();
    expect(clients[0]?.end).not.toHaveBeenCalled();
    expect(clients[1]?.end).not.toHaveBeenCalled();
  });

  it.each([
    ['the connection handshake', 0, Error],
    ['a statement after BEGIN', 2, DrizzleQueryError],
  ] as const)('fails an operation whose Hyperdrive socket stops answering %s', async (_name, answered, failure) => {
    // The deadlines are node-postgres's own `connectionTimeoutMillis` and
    // `query_timeout` timers, which take no clock: only patched timers move them.
    vi.useFakeTimers();
    try {
      const withDatabase = createWorkshopDatabaseExecutor(createCloudflareWorkshopDatabaseSessionFactory(
        () => ({ connectionString: 'postgresql://workshop:secret@hyperdrive.local/workshop' } as Hyperdrive),
        (config) => new Client({ ...config, stream: () => new SilentHyperdriveSocket(answered) }),
      ));
      const outcome = withDatabase(
        (database) => database.transaction((transaction) => transaction.execute(sql`select 1`)),
        { DAOYUAN_ENVIRONMENT: 'preview' },
      ).then(() => 'answered', (error: unknown) => error);

      // The severed Preview scans waited 6.5 to 14 minutes for the runtime (#699).
      await vi.advanceTimersByTimeAsync(3 * 60 * 1_000);

      expect(await Promise.race([outcome, Promise.resolve('waiting')])).toBeInstanceOf(failure);
    } finally {
      vi.useRealTimers();
    }
  });

  it('fails closed when the Hyperdrive binding is unavailable', async () => {
    const createClient = vi.fn(() => createClientDouble());
    const openSession = createCloudflareWorkshopDatabaseSessionFactory(
      () => undefined,
      createClient,
    );

    await expect(openSession({ DAOYUAN_ENVIRONMENT: 'production' }))
      .rejects.toMatchObject({
        code: 'WORKSHOP_DATABASE_CONFIGURATION_INVALID',
        variableName: 'WORKSHOP_DATABASE',
      });
    expect(createClient).not.toHaveBeenCalled();
  });
});
