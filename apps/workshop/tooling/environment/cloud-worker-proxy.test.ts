import { once } from 'node:events';
import { createServer as createProxy } from 'node:http';
import { createServer as createOrigin } from 'node:https';
import type { AddressInfo } from 'node:net';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';

import { getEntrySocketHttpOptions, InstanceOptionsSchema, Miniflare } from 'miniflare';
import { createServer } from 'vite';
import { describe, expect, it, onTestFinished } from 'vitest';

import { fallbackHttpsProxy } from './cloud-proxy';
import { cloudWorkerProxy } from './cloud-worker-proxy';

async function createTestOrigin() {
  // Trust Miniflare's localhost certificate only for the duration of the test.
  const socket = await getEntrySocketHttpOptions(InstanceOptionsSchema.parse({ https: true }));
  const keys = 'https' in socket && socket.https.tlsOptions?.keypair;
  if (!keys || !keys.certificateChain) throw new Error('Missing local TLS certificate');
  const trusted = getCACertificates();
  setDefaultCACertificates([keys.certificateChain]);
  onTestFinished(() => setDefaultCACertificates(trusted));

  return createOrigin({ key: keys.privateKey, cert: keys.certificateChain }, async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    response.writeHead(307, { location: '/next' });
    response.end(JSON.stringify([request.method, request.url, request.headers.authorization, body]));
  });
}

async function startDirectOrigin() {
  const origin = await createTestOrigin();
  origin.listen(0, '127.0.0.1');
  await once(origin, 'listening');
  onTestFinished(() => origin[Symbol.asyncDispose]());
  return (origin.address() as AddressInfo).port;
}

async function startTestProxy() {
  const origin = await createTestOrigin();
  const proxy = createProxy();
  proxy.on('connect', (request, client) => {
    if (request.url !== 'localhost:443') return client.destroy();
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    origin.emit('connection', client);
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  onTestFinished(() => proxy[Symbol.asyncDispose]());
  return `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
}

async function startVite(httpsProxy: string, noProxy = 'internal.invalid') {
  const vite = await createServer({
    configFile: false,
    envFile: false,
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true },
    plugins: [cloudWorkerProxy(
      { https_proxy: httpsProxy, no_proxy: noProxy },
      { probeDirect: async () => false },
    )],
  });
  onTestFinished(() => vite.close());
  return vite;
}

function startWorker(name: string) {
  const contents = `export default {
    fetch(request) {
      return fetch(new URL('/upload?part=2', request.url), {
        method: 'POST', headers: { authorization: 'Bearer fixture' },
        body: 'payload', redirect: 'manual',
      });
    },
  };`;
  const runtime = new Miniflare({
    cf: false,
    telemetry: { enabled: false },
    workers: [{
      config: {
        name,
        compatibilityDate: '2026-10-12',
        manifest: { mainModule: 'probe.mjs', modules: { 'probe.mjs': { type: 'esm', contents } } },
      },
    }],
  });
  onTestFinished(() => runtime.dispose());
  return runtime;
}

describe('Workshop development Worker egress', () => {
  it('keeps a direct connection when the TLS handshake succeeds despite a configured proxy', async () => {
    const port = await startDirectOrigin();
    const proxy = await fallbackHttpsProxy(
      { HTTPS_PROXY: 'http://127.0.0.1:9' },
      { host: 'localhost', port, protocol: 'tls' },
      {},
    );
    expect(proxy).toBeUndefined();
  });

  it('tunnels Worker requests with their original body, credentials and redirect policy', async () => {
    await startVite(await startTestProxy());
    const worker = startWorker('daoyuan-workshop-local');
    const response = await worker.dispatchFetch('https://localhost/', { redirect: 'manual' });
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('/next');
    expect(await response.json()).toEqual(['POST', '/upload?part=2', 'Bearer fixture', 'payload']);
  });

  it('keeps excluded destinations off the proxy when other requests need it', async () => {
    const port = await startDirectOrigin();
    await startVite('http://127.0.0.1:9', 'localhost');
    const worker = startWorker('daoyuan-workshop-local');
    const response = await worker.dispatchFetch(`https://localhost:${port}/`, { redirect: 'manual' });
    expect(response.status).toBe(307);
    await response.body?.cancel();
  });

  it('keeps the existing remote binding Worker connected across a Vite restart', async () => {
    const proxy = await startTestProxy();
    const first = await startVite(proxy);
    const worker = startWorker('ProxyWorker');
    await worker.ready;
    await startVite(proxy);
    await first.close();
    const response = await worker.dispatchFetch('https://localhost/', { redirect: 'manual' });
    expect(response.status).toBe(307);
    await response.body?.cancel();
  });
});
