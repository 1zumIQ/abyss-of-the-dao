import { Client } from 'pg';
import { describe, expect, it, vi } from 'vitest';

import {
  createCloudflareWorkshopDatabaseSessionFactory,
} from './database';

function createClientDouble() {
  return Object.assign(Object.create(Client.prototype) as Client, {
    connect: vi.fn<() => Promise<void>>().mockResolvedValue(),
    end: vi.fn<() => Promise<void>>().mockResolvedValue(),
  });
}

describe('Cloudflare Workshop database sessions', () => {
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
    expect(createClient).toHaveBeenNthCalledWith(1, {
      connectionString: 'postgresql://hyperdrive.local/workshop',
    });
    expect(clients[0]?.connect).toHaveBeenCalledOnce();
    expect(clients[1]?.connect).toHaveBeenCalledOnce();
    expect(clients[0]?.end).not.toHaveBeenCalled();
    expect(clients[1]?.end).not.toHaveBeenCalled();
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
