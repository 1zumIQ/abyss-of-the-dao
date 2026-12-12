import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';

import { EnvHttpProxyAgent, WebSocket, type Dispatcher } from 'undici';

import { fallbackHttpsProxy, type DirectProbeOptions } from './cloud-proxy';

/**
 * Cloud sessions (Claude Code Cloud, Codex Cloud) reach the internet only
 * through an HTTPS proxy, so the raw Postgres connection that local Hyperdrive
 * opens to Neon on port 5432 is refused. Neon also serves the Postgres
 * protocol over a WebSocket on 443 (`wss://<host>/v2`, the endpoint its
 * serverless driver uses), which the proxy tunnels. This bridge listens on
 * loopback and carries each Hyperdrive connection over that WebSocket, so
 * development reads and writes the same Preview database. TLS is the
 * WebSocket's, which is why the bridged connection string disables Postgres
 * TLS. Nothing changes where the direct connection works.
 */

const NEON_HOST_SUFFIX = '.neon.tech';
const DEFAULT_POSTGRES_PORT = 5432;

export type DatabaseBridge = Readonly<{
  /** The connection string local Hyperdrive uses instead of the configured one. */
  connectionString: string;
  close: () => Promise<void>;
}>;

/** The configured URL with its host replaced by the loopback bridge. */
export function bridgedConnectionString(connectionString: string, port: number): string {
  const url = new URL(connectionString);
  url.hostname = '127.0.0.1';
  url.port = String(port);
  url.searchParams.set('sslmode', 'disable');
  // SCRAM channel binding needs Postgres-level TLS, which the bridge replaces.
  url.searchParams.delete('channel_binding');
  return url.toString();
}

function relay(client: Socket, target: string, dispatcher: Dispatcher): void {
  // Paused until the WebSocket opens, so no client bytes arrive early.
  client.pause();
  const socket = new WebSocket(target, { dispatcher });
  socket.binaryType = 'arraybuffer';
  const close = () => {
    client.destroy();
    if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) {
      socket.close();
    }
  };
  socket.addEventListener('open', () => {
    client.on('data', (chunk: Buffer) => socket.send(chunk));
    client.resume();
  });
  socket.addEventListener('message', (event) => {
    client.write(Buffer.from(event.data as ArrayBuffer));
  });
  socket.addEventListener('error', close);
  socket.addEventListener('close', close);
  client.on('error', close);
  client.on('close', close);
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolveListen();
    });
  });
  return (server.address() as AddressInfo).port;
}

/**
 * Starts the bridge when the database is a Neon host, an HTTPS proxy is
 * configured and a direct connection fails; otherwise returns `undefined` and
 * development connects directly as before.
 */
export async function startCloudDatabaseBridge(
  connectionString: string,
  environment: Readonly<Record<string, string | undefined>>,
  options: DirectProbeOptions = {},
): Promise<DatabaseBridge | undefined> {
  const url = new URL(connectionString);
  const host = url.hostname;
  const port = url.port === '' ? DEFAULT_POSTGRES_PORT : Number(url.port);
  if (!host.endsWith(NEON_HOST_SUFFIX)) return undefined;
  const proxy = await fallbackHttpsProxy(environment, { host, port, protocol: 'tcp' }, options);
  if (!proxy) return undefined;

  const noProxy = environment.NO_PROXY ?? environment.no_proxy;
  const dispatcher = new EnvHttpProxyAgent({
    httpsProxy: proxy,
    ...(noProxy === undefined ? {} : { noProxy }),
  });
  const target = `wss://${host}/v2?address=${encodeURIComponent(`${host}:${port}`)}`;
  const sockets = new Set<Socket>();
  const server = createServer((client) => {
    sockets.add(client);
    client.once('close', () => sockets.delete(client));
    relay(client, target, dispatcher);
  });
  const bridgePort = await listen(server);
  return Object.freeze({
    connectionString: bridgedConnectionString(connectionString, bridgePort),
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
      await dispatcher.close();
    },
  });
}
