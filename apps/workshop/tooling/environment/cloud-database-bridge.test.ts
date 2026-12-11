import { describe, expect, it } from 'vitest';

import { bridgedConnectionString, startCloudDatabaseBridge } from './cloud-database-bridge';

const neonUrl = 'postgresql://user:secret@ep-example-pooler.c-3.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require';
const proxied = { HTTPS_PROXY: 'http://127.0.0.1:9' };

describe('cloud database bridge', () => {
  it('points the connection at the loopback bridge without Postgres TLS', () => {
    const url = new URL(bridgedConnectionString(neonUrl, 41000));
    expect(url.host).toBe('127.0.0.1:41000');
    expect(url.username).toBe('user');
    expect(url.password).toBe('secret');
    expect(url.pathname).toBe('/neondb');
    expect(url.searchParams.get('sslmode')).toBe('disable');
    expect(url.searchParams.has('channel_binding')).toBe(false);
  });

  it('stays out of the way when the direct connection works', async () => {
    const probes: string[] = [];
    const bridge = await startCloudDatabaseBridge(neonUrl, proxied, {
      probeDirect: async (host, port) => {
        probes.push(`${host}:${port}`);
        return true;
      },
    });
    expect(bridge).toBeUndefined();
    expect(probes).toEqual(['ep-example-pooler.c-3.ap-southeast-1.aws.neon.tech:5432']);
  });

  it('needs a Neon host and an HTTPS proxy', async () => {
    const blocked = { probeDirect: async () => false };
    await expect(startCloudDatabaseBridge(neonUrl, {}, blocked)).resolves.toBeUndefined();
    await expect(startCloudDatabaseBridge(
      'postgresql://user:secret@db-pooler.example.com/app',
      proxied,
      blocked,
    )).resolves.toBeUndefined();
  });

  it('listens on loopback when a proxied session cannot connect directly', async () => {
    const bridge = await startCloudDatabaseBridge(neonUrl, { https_proxy: proxied.HTTPS_PROXY }, {
      probeDirect: async () => false,
    });
    try {
      expect(bridge).toBeDefined();
      expect(new URL(bridge!.connectionString).hostname).toBe('127.0.0.1');
    } finally {
      await bridge?.close();
    }
  });
});
