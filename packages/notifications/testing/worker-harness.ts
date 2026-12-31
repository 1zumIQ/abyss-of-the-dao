import { fileURLToPath, URL } from 'node:url';

import { build } from 'esbuild';
import { Miniflare, type StructuredLogsHandler, type WebSocket as MiniflareWebSocket } from 'miniflare';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { NOTIFICATION_SHARED_FEED_NAME } from '@daoyuan/notifications/contracts';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';

const COMPATIBILITY_DATE = '2026-10-12';
export const TEST_ORIGIN = 'https://notifications.test';
const SESSION_SECRET = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
export const VARIABLES = {
  DAOYUAN_ENVIRONMENT: 'production',
  DAOYUAN_AUTH_ORIGIN: TEST_ORIGIN,
  DAOYUAN_AUTH_SESSION_SECRET: SESSION_SECRET,
};

// Miniflare cannot advance workerd's clock. Age only the persisted times
// needed by a probe, leaving admission, storage reads and frame handling live.
const WORKER_ENTRY = `
  export { NotificationAdministration, NotificationFeed } from '@daoyuan/notifications/worker';
  import { handleNotificationRequest, NotificationUser as User } from '@daoyuan/notifications/worker';
  export class NotificationUser extends User {
    expireSessions() {
      for (const socket of this.ctx.getWebSockets()) {
        socket.serializeAttachment({ ...socket.deserializeAttachment(), expiresAt: Date.now() - 1 });
      }
    }
    failNextSend() {
      const { send } = WebSocket.prototype;
      WebSocket.prototype.send = () => {
        WebSocket.prototype.send = send;
        throw new TypeError('Injected send failure');
      };
    }
  }
  export default { fetch: (request, environment) => handleNotificationRequest(request, environment) };
`;

/** Stands in for Workshop: calls the real entrypoint over a real service binding. */
const ADMIN_CLIENT = `
  export default {
    async fetch(request, environment) {
      const { method, args } = await request.json();
      try {
        const response = Response.json({ result: await environment.ADMIN[method](...args) });
        if (typeof gc === 'function') {
          // Collect while the caller still owns the request. Give workerd a turn to run finalizers.
          gc();
          await scheduler.wait(0);
          gc();
          console.log('Collected administration RPC result');
        }
        return response;
      } catch (error) {
        return Response.json({ thrown: String(error) }, { status: 500 });
      }
    },
  };
`;

async function bundleWorker(): Promise<string> {
  const bundled = await build({
    absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
    bundle: true,
    conditions: ['cloudflare', 'workerd'],
    external: ['node:*', 'cloudflare:*'],
    format: 'esm',
    logLevel: 'silent',
    platform: 'browser',
    plugins: [{
      name: 'empty-server-only-marker',
      setup(esbuild) {
        esbuild.onResolve({ filter: new RegExp('^server-only$') }, () => ({ namespace: 'empty-server-only-marker', path: 'server-only' }));
        esbuild.onLoad({ filter: new RegExp('.*'), namespace: 'empty-server-only-marker' }, () => ({ contents: 'export {};', loader: 'js' }));
      },
    }],
    stdin: { contents: WORKER_ENTRY, loader: 'js', resolveDir: fileURLToPath(new URL('../src/worker', import.meta.url)), sourcefile: 'notification-worker-entry.js' },
    write: false,
  });
  const output = bundled.outputFiles[0];
  if (!output) throw new TypeError('Notification Worker test bundle is empty');
  return output.text;
}

// The bundle's inputs are the same for every harness a test file starts, so it builds once per file.
let workerBundle: Promise<string> | undefined;

type Frame = Readonly<Record<string, unknown>>;

/** One browser socket, with frames queued for sequential assertions. */
export class TestSocket {
  private readonly frames: Frame[] = [];
  private readonly waiters: ((frame: Frame) => void)[] = [];
  private nextId = 1;
  readonly closed: Promise<number>;

  constructor(readonly socket: MiniflareWebSocket) {
    socket.addEventListener('message', (event) => {
      if (typeof event.data !== 'string' || event.data === 'pong') return;
      const frame = JSON.parse(event.data) as Frame;
      const waiter = this.waiters.shift();
      if (waiter) waiter(frame);
      else this.frames.push(frame);
    });
    this.closed = new Promise((resolve) => {
      socket.addEventListener('close', (event) => resolve(event.code), { once: true });
    });
    socket.accept();
  }

  next(): Promise<Frame> {
    const frame = this.frames.shift();
    if (frame) return Promise.resolve(frame);
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timed out waiting for a frame')), 5_000);
      this.waiters.push((value) => { clearTimeout(timeout); resolve(value); });
    });
  }

  async request(op: string, fields: Frame = {}): Promise<Frame> {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, op, ...fields }));
    // Events that arrive first stay queued, in order, for the test to read next.
    const earlier: Frame[] = [];
    for (;;) {
      const frame = await this.next();
      if (frame.type === 'res' && frame.id === id) {
        this.frames.unshift(...earlier);
        return frame;
      }
      earlier.push(frame);
    }
  }

  /** Every frame already received, without waiting. */
  queued(): readonly Frame[] {
    return this.frames;
  }
}

export class NotificationWorkerHarness {
  private constructor(private readonly miniflare: Miniflare) {}

  static async start(
    handleStructuredLogs?: StructuredLogsHandler,
    variables: Readonly<Record<string, string>> = VARIABLES,
  ): Promise<NotificationWorkerHarness> {
    const miniflare = new Miniflare({
      handleStructuredLogs,
      unsafeInspectDurableObjects: true,
      workers: [
        {
          config: {
            name: 'notifications',
            compatibilityDate: COMPATIBILITY_DATE,
            compatibilityFlags: ['nodejs_compat'],
            manifest: {
              mainModule: 'notification-worker.mjs',
              modules: { 'notification-worker.mjs': { type: 'esm', contents: await (workerBundle ??= bundleWorker()) } },
            },
            exports: {
              NotificationFeed: { type: 'durable-object', storage: 'sqlite' },
              NotificationUser: { type: 'durable-object', storage: 'sqlite' },
            },
            env: {
              ...Object.fromEntries(Object.entries(variables).map(([name, value]) => [name, { type: 'text' as const, value }])),
              NOTIFICATION_FEED: { type: 'durable-object', worker: 'notifications', exportName: 'NotificationFeed' },
              NOTIFICATION_USER: { type: 'durable-object', worker: 'notifications', exportName: 'NotificationUser' },
            },
          },
        },
        {
          config: {
            name: 'admin-client',
            compatibilityDate: COMPATIBILITY_DATE,
            manifest: {
              mainModule: 'admin-client.mjs',
              modules: { 'admin-client.mjs': { type: 'esm', contents: ADMIN_CLIENT } },
            },
            env: { ADMIN: { type: 'worker', worker: 'notifications', exportName: 'NotificationAdministration' } },
          },
        },
      ],
    });
    await miniflare.ready;
    return new NotificationWorkerHarness(miniflare);
  }

  dispose(): Promise<void> {
    return this.miniflare.dispose();
  }

  /** Evicts the shared feed object as idle workerd would, keeping its sockets hibernated. */
  hibernateFeed(): Promise<void> {
    return this.miniflare.unsafeEvictDurableObject('notifications', 'NotificationFeed', {
      name: NOTIFICATION_SHARED_FEED_NAME,
      webSockets: 'hibernate',
    });
  }

  async ageNotice(id: string, ms: number): Promise<void> {
    const feed = await this.miniflare.unsafeGetDurableObjectStorage('notifications', 'NotificationFeed', {
      name: NOTIFICATION_SHARED_FEED_NAME,
    });
    await feed.exec(
      'UPDATE notifications SET published_at = published_at - ?1, closes_at = closes_at - ?1, sort_at = sort_at - ?1 WHERE id = ?2',
      ms, id,
    );
  }

  /** Leaves a notice as rows from before sends were recorded: no sender, batch, recipient account or marks. */
  async forgetSend(id: string): Promise<void> {
    const feed = await this.miniflare.unsafeGetDurableObjectStorage('notifications', 'NotificationFeed', {
      name: NOTIFICATION_SHARED_FEED_NAME,
    });
    await feed.exec(
      'UPDATE notifications SET sender = NULL, batch_id = NULL, recipient_discord_id = NULL, read_stage = NULL, dismissed = NULL WHERE id = ?1',
      id,
    );
  }

  /** Stores bytes no version of the poll codec can read. */
  async corruptPolls(id: string): Promise<void> {
    const feed = await this.miniflare.unsafeGetDurableObjectStorage('notifications', 'NotificationFeed', {
      name: NOTIFICATION_SHARED_FEED_NAME,
    });
    await feed.exec("UPDATE notifications SET polls = '{}' WHERE id = ?1", id);
  }

  private async user(discordId: string) {
    const users = await this.miniflare.getDurableObjectNamespace('NOTIFICATION_USER');
    return users.getByName(`discord:${discordId}`) as unknown as { expireSessions(): Promise<void>; failNextSend(): Promise<void> };
  }

  async expireSessions(discordId: string): Promise<void> {
    await (await this.user(discordId)).expireSessions();
  }

  /** The next frame the account's user object sends to any socket throws. */
  async failNextUserSend(discordId: string): Promise<void> {
    await (await this.user(discordId)).failNextSend();
  }

  async sessionCookie(discordId: string): Promise<string> {
    const config = readAuthSessionRuntimeConfig(VARIABLES);
    const { token } = await createDiscordSessionToken(
      { id: discordId, username: 'tester', displayName: 'Tester', avatarHash: null },
      config,
      DAOYUAN_WIKI_LEGAL_VERSION,
    );
    return `${config.primaryCookieName}=${token}`;
  }

  dispatch(path: string, init: RequestInit = {}): Promise<Response> {
    return this.miniflare.dispatchFetch(`${TEST_ORIGIN}${path}`, init as never) as unknown as Promise<Response>;
  }

  async upgrade(path: string, headers: Record<string, string>): Promise<Response & { webSocket: MiniflareWebSocket | null }> {
    return await this.miniflare.dispatchFetch(`${TEST_ORIGIN}${path}`, {
      headers: { Upgrade: 'websocket', Origin: TEST_ORIGIN, ...headers },
    }) as never;
  }

  async connect(path: string, discordId: string, headers: Record<string, string> = {}): Promise<TestSocket> {
    const response = await this.upgrade(path, { Cookie: await this.sessionCookie(discordId), ...headers });
    if (response.status !== 101 || !response.webSocket) throw new Error(`Upgrade failed with ${response.status}`);
    return new TestSocket(response.webSocket);
  }

  async admin(method: string, ...args: unknown[]): Promise<unknown> {
    const worker = await this.miniflare.getWorker('admin-client');
    const response = await worker.fetch(TEST_ORIGIN, { method: 'POST', body: JSON.stringify({ method, args }) });
    const body = await response.json() as { result?: unknown; thrown?: string };
    if (body.thrown !== undefined) throw new Error(body.thrown);
    return body.result;
  }
}
