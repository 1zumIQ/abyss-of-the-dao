import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { build } from 'esbuild';

import {
  DYMOD_ARTIFACT_MEDIA_TYPE,
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/media-types';
import {
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';

const packageId =
  'mod:pub_v1_0123456789abcdef0123456789abcdef.private_fetch';
const version = '1.2.3';
const signingKeyId = 'workshop-signing-key';
const privateArtifactUrl =
  'https://private-blob.example/artifact.dymod?token=private-secret';
const artifactBytes = new Uint8Array([9, 8, 7, 6]);
const releaseDocumentBytes = new TextEncoder().encode('release-document');
const workshopTavernHostCapabilities = JSON.stringify({
  captureSnapshot: true,
  prepareApply: true,
  applyPrepared: true,
  transferableArtifacts: true,
  transferableSnapshots: true,
  pageOwnedChrome: true,
});

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

const artifactSha256 = sha256(artifactBytes);
const releaseDocumentSha256 = sha256(releaseDocumentBytes);

type RecordedRequest = Readonly<{
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
}>;

type FixtureServer = Readonly<{
  origin: string;
  close(): Promise<void>;
}>;

let workshopBrowserBundle = '';
let clientServer: FixtureServer;
let hostServer: FixtureServer;
const capabilityRequests: RecordedRequest[] = [];

function send(
  response: ServerResponse,
  status: number,
  contentType: string,
  body: string | Uint8Array,
): void {
  const bytes = typeof body === 'string' ? Buffer.from(body) : Buffer.from(body);
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Length': String(bytes.byteLength),
    'Content-Type': contentType,
  });
  response.end(bytes);
}

async function startServer(
  handler: (request: IncomingMessage, response: ServerResponse) => void,
): Promise<FixtureServer> {
  const server = createServer(handler);
  await new Promise<void>((resolve, reject) => {
    server.listen(0, '127.0.0.1', resolve).once('error', reject);
  });
  const address = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    }),
  };
}

function workshopClientHtml(): string {
  return `<!doctype html>
    <html lang="en">
      <head><meta charset="utf-8"><title>Workshop browser client</title></head>
      <body>
        <script src="/workshop-browser-e2e.js"></script>
        <script>
          const actions = ['handshake_0123456789', 'prepare_0123456789'];
          const bridge = WorkshopE2E.createWorkshopTavernBridgeClient({
            targetWindow: window,
            createActionId: () => actions.shift(),
          });
          const fixture = {
            bridge,
            status: bridge.getSnapshot(),
            async transfer() {
              const transfer = {
                release: {
                  packageId: 'mod:publisher.example',
                  version: '1.0.0',
                  artifact: {
                    sha256: '${'a'.repeat(64)}',
                    byteLength: 4,
                    mediaType: '${DYMOD_ARTIFACT_MEDIA_TYPE}',
                  },
                  releaseDocumentSha256: '${'b'.repeat(64)}',
                  signingKeyId: 'test-signing-key',
                },
                releaseDocumentBytes: new Uint8Array([1, 2, 3]),
                artifactBytes: new Uint8Array([4, 5, 6, 7]),
              };
              const prepared = await bridge.prepareApply({
                snapshotId: 'snapshot_0123456789',
                registry: {
                  trustDomain: 'preview',
                  generation: '1',
                  indexSha256: '${'c'.repeat(64)}',
                },
                packages: [{
                  release: {
                    packageId: transfer.release.packageId,
                    version: transfer.release.version,
                    artifact: transfer.release.artifact,
                    releaseDocumentSha256:
                      transfer.release.releaseDocumentSha256,
                  },
                  entries: [],
                }],
                worldbookEntries: [],
                regexes: [],
                builtinRegexChanges: [],
                primarySwitches: [],
              }, [transfer]);
              return {
                detachedArtifactBytes: transfer.artifactBytes.byteLength,
                detachedReleaseDocumentBytes:
                  transfer.releaseDocumentBytes.byteLength,
                prepared,
              };
            },
          };
          bridge.subscribe(() => {
            fixture.status = bridge.getSnapshot();
          });
          bridge.connect();
          window.__workshopBridgeFixture = fixture;
        </script>
      </body>
    </html>`;
}

function bridgeHostHtml(): string {
  return `<!doctype html>
    <html lang="en">
      <head><meta charset="utf-8"><title>Workshop bridge host</title></head>
      <body>
        <iframe title="Workshop bridge client" src="${clientServer.origin}/bridge-client"></iframe>
        <script>
          const state = { artifactBytes: [], releaseDocumentBytes: [] };
          window.__workshopBridgeHost = state;
          const iframe = document.querySelector('iframe');
          iframe.addEventListener('load', () => {
            const channel = new MessageChannel();
            channel.port1.addEventListener('message', (event) => {
              const message = event.data.data;
              if (message.type === 'handshake') {
                channel.port1.postMessage({
                  schemaVersion: ${WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION},
                  data: {
                    source: '${WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE}',
                    channelId: 'channel_0123456789',
                    sessionNonce: 'session_0123456789',
                    type: 'ready',
                    actionId: message.actionId,
                    releaseId: 'release-1',
                    generation: 1,
                    capabilities: ${workshopTavernHostCapabilities},
                  },
                });
                return;
              }
              if (message.type !== 'prepare-apply') return;
              state.releaseDocumentBytes =
                Array.from(message.artifacts[0].releaseDocumentBytes);
              state.artifactBytes =
                Array.from(message.artifacts[0].artifactBytes);
              channel.port1.postMessage({
                schemaVersion: ${WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION},
                data: {
                  source: '${WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE}',
                  channelId: 'channel_0123456789',
                  sessionNonce: 'session_0123456789',
                  type: 'prepared',
                  actionId: message.actionId,
                  snapshotId: message.plan.snapshotId,
                  previewId: 'preview_0123456789',
                  planHash: '${'d'.repeat(64)}',
                },
              });
            });
            channel.port1.start();
            iframe.contentWindow.postMessage({
              schemaVersion: ${WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION},
              data: {
                source: '${WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE}',
                channelId: 'channel_0123456789',
                sessionNonce: 'session_0123456789',
                type: 'ready',
                actionId: 'connect_0123456789',
                releaseId: 'release-1',
                generation: 1,
                capabilities: ${workshopTavernHostCapabilities},
              },
            }, '${clientServer.origin}', [channel.port2]);
          }, { once: true });
        </script>
      </body>
    </html>`;
}

function tavernHostHtml(): string {
  return `<!doctype html>
    <html lang="zh-CN">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>JS-Slash-Runner Tavern fixture</title>
      </head>
      <body>
        <main id="chat" tabindex="-1">Tavern fixture chat</main>
      </body>
    </html>`;
}

test.beforeAll(async () => {
  const workshopRoot = path.resolve('apps/workshop');
  const bundle = await build({
    absWorkingDir: workshopRoot,
    bundle: true,
    format: 'iife',
    globalName: 'WorkshopE2E',
    platform: 'browser',
    target: 'chrome111',
    tsconfig: path.join(workshopRoot, 'tsconfig.json'),
    write: false,
    stdin: {
      contents: [
        "export { createWorkshopTavernBridgeClient } from './src/modules/local-preview/client/tavern-bridge';",
        "export { createWorkshopPrivateArtifactClient } from './src/modules/local-preview/client/private-artifact-fetch';",
      ].join('\n'),
      resolveDir: workshopRoot,
      sourcefile: 'workshop-browser-e2e.ts',
    },
  });
  workshopBrowserBundle = bundle.outputFiles[0]?.text ?? '';
  if (workshopBrowserBundle === '') {
    throw new Error('Workshop browser fixture bundle was not created');
  }

  clientServer = await startServer((request, response) => {
    const pathname = new URL(
      request.url ?? '/',
      'http://fixture.invalid',
    ).pathname;
    if (pathname === '/workshop-browser-e2e.js') {
      send(response, 200, 'text/javascript; charset=utf-8', workshopBrowserBundle);
      return;
    }
    if (pathname === '/bridge-client' || pathname === '/private-client') {
      send(response, 200, 'text/html; charset=utf-8', workshopClientHtml());
      return;
    }
    if (pathname.endsWith('/artifact')) {
      capabilityRequests.push({
        method: request.method ?? '',
        url: request.url ?? '',
        headers: request.headers,
      });
      send(response, 200, 'application/json', JSON.stringify({
        schemaVersion: 1,
        data: {
          packageId,
          version,
          artifact: {
            sha256: artifactSha256,
            byteLength: artifactBytes.byteLength,
            mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
          },
          signingKeyId,
          download: {
            url: privateArtifactUrl,
            validUntil: '2026-07-24T12:05:00.000Z',
          },
        },
      }));
      return;
    }
    send(response, 404, 'text/plain; charset=utf-8', 'not found');
  });

  hostServer = await startServer((_request, response) => {
    const pathname = new URL(
      _request.url ?? '/',
      'http://fixture.invalid',
    ).pathname;
    if (pathname === '/bridge-host') {
      send(response, 200, 'text/html; charset=utf-8', bridgeHostHtml());
      return;
    }
    if (pathname === '/tavern-host') {
      send(response, 200, 'text/html; charset=utf-8', tavernHostHtml());
      return;
    }
    send(response, 404, 'text/plain; charset=utf-8', 'not found');
  });
});

test.afterAll(async () => {
  await Promise.all([clientServer.close(), hostServer.close()]);
});

type BrowserBridgeFixture = Readonly<{
  status: Readonly<{ status: string }>;
  transfer(): Promise<Readonly<{
    detachedArtifactBytes: number;
    detachedReleaseDocumentBytes: number;
    prepared: Readonly<{
      snapshotId: string;
      previewId: string;
    }>;
  }>>;
}>;

test('real browser binds the cross-origin parent and transfers artifact ownership', async ({ page }) => {
  await page.goto(`${hostServer.origin}/bridge-host`);
  const child = page.frame({ url: `${clientServer.origin}/bridge-client` });
  if (!child) throw new Error('Missing Workshop bridge fixture iframe');

  await expect.poll(() => child.evaluate(() => (
    (window as typeof window & {
      __workshopBridgeFixture: BrowserBridgeFixture;
    }).__workshopBridgeFixture.status.status
  ))).toBe('ready');

  const result = await child.evaluate(() => (
    (window as typeof window & {
      __workshopBridgeFixture: BrowserBridgeFixture;
    }).__workshopBridgeFixture.transfer()
  ));
  expect(result).toMatchObject({
    detachedArtifactBytes: 0,
    detachedReleaseDocumentBytes: 0,
    prepared: {
      snapshotId: 'snapshot_0123456789',
      previewId: 'preview_0123456789',
    },
  });
  await expect.poll(() => page.evaluate(() => (
    (window as typeof window & {
      __workshopBridgeHost: {
        artifactBytes: number[];
        releaseDocumentBytes: number[];
      };
    }).__workshopBridgeHost
  ))).toEqual({
    artifactBytes: [4, 5, 6, 7],
    releaseDocumentBytes: [1, 2, 3],
  });
});

type BrowserArtifactClient = Readonly<{
  download(input: Readonly<{
    release: unknown;
    releaseDocumentBytes: Uint8Array;
  }>): Promise<Readonly<{
    artifactBytes: Uint8Array;
    releaseDocumentBytes: Uint8Array;
  }>>;
}>;

test('real browser Blob hop omits Cookie, Auth, DPoP, and referrer', async ({
  context,
  page,
}) => {
  capabilityRequests.length = 0;
  await context.addCookies([
    {
      name: 'workshop_session',
      value: 'private-session',
      url: `${clientServer.origin}/`,
    },
    {
      name: 'blob_session',
      value: 'must-not-leak',
      url: 'https://private-blob.example/',
    },
  ]);
  const blobRequests: Array<Readonly<{
    url: string;
    headers: Record<string, string>;
  }>> = [];
  await page.route('https://private-blob.example/**', async (route) => {
    blobRequests.push({
      url: route.request().url(),
      headers: await route.request().allHeaders(),
    });
    await route.fulfill({
      status: 200,
      headers: {
        'Access-Control-Allow-Origin': clientServer.origin,
        'Cache-Control': 'no-store',
        'Content-Length': String(artifactBytes.byteLength),
        'Content-Type': DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      },
      body: Buffer.from(artifactBytes),
    });
  });
  await page.goto(`${clientServer.origin}/private-client`);

  const output = await page.evaluate(async ({
    artifactMediaType,
    expectedArtifactSha256,
    expectedReleaseDocumentSha256,
    packageId: selectedPackageId,
    releaseDocument,
    version: selectedVersion,
  }) => {
    const api = (window as typeof window & {
      WorkshopE2E: {
        createWorkshopPrivateArtifactClient(options: Readonly<{
          fetchCapability(
            input: string | URL,
            init: RequestInit,
          ): Promise<Response>;
          now(): number;
        }>): BrowserArtifactClient;
      };
    }).WorkshopE2E;
    const client = api.createWorkshopPrivateArtifactClient({
      fetchCapability(input, init) {
        const headers = new Headers(init.headers);
        headers.set('Authorization', 'DPoP browser-access-token');
        headers.set('DPoP', 'browser-proof');
        return fetch(input, { ...init, headers });
      },
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });
    const result = await client.download({
      release: {
        packageId: selectedPackageId,
        version: selectedVersion,
        artifact: {
          sha256: expectedArtifactSha256,
          byteLength: 4,
          mediaType: artifactMediaType,
        },
        releaseDocumentSha256: expectedReleaseDocumentSha256,
      },
      releaseDocumentBytes: Uint8Array.from(releaseDocument),
    });
    return {
      artifactBytes: [...result.artifactBytes],
      releaseDocumentBytes: [...result.releaseDocumentBytes],
    };
  }, {
    artifactMediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    expectedArtifactSha256: artifactSha256,
    expectedReleaseDocumentSha256: releaseDocumentSha256,
    packageId,
    releaseDocument: [...releaseDocumentBytes],
    version,
  });

  expect(output).toEqual({
    artifactBytes: [...artifactBytes],
    releaseDocumentBytes: [...releaseDocumentBytes],
  });
  expect(capabilityRequests).toHaveLength(1);
  expect(capabilityRequests[0]).toMatchObject({
    method: 'GET',
  });
  expect(capabilityRequests[0]?.headers.authorization)
    .toBe('DPoP browser-access-token');
  expect(capabilityRequests[0]?.headers.dpop).toBe('browser-proof');
  expect(capabilityRequests[0]?.headers.cookie)
    .toContain('workshop_session=private-session');
  expect(blobRequests).toHaveLength(1);
  expect(blobRequests[0]?.url).toBe(privateArtifactUrl);
  expect(blobRequests[0]?.headers.authorization).toBeUndefined();
  expect(blobRequests[0]?.headers.dpop).toBeUndefined();
  expect(blobRequests[0]?.headers.cookie).toBeUndefined();
  expect(blobRequests[0]?.headers.referer).toBeUndefined();
});

type TavernFixture = {
  characterId: string;
  calls: Record<string, number>;
  buttons: ScriptButtonFixture[];
  initialPublicApi?: unknown;
  publicApiWait?: Promise<void>;
  slashCommands: Record<string, SlashCommandFixture>;
  slashCommandRegistrations: SlashCommandFixture[];
  emitButtonClicked(name: string): void;
  emitChatChanged(): void;
};

type ScriptButtonFixture = Readonly<{ name: string; visible: boolean }>;

type SlashCommandFixture = Readonly<{
  name: string;
  callback(): unknown;
  helpString: string;
}>;

type SlashCommandSourceWindowFixture = Window & Readonly<{
  SillyTavern?: Readonly<{
    SlashCommandParser?: Readonly<{
      commands: Record<string, SlashCommandFixture>;
    }>;
  }>;
}>;

async function readWorkshopSlashCommandState(page: Page) {
  return page.evaluate(() => {
    const runner = document.querySelector<HTMLIFrameElement>(
      'iframe[data-js-slash-runner]',
    );
    const fixture = (window as typeof window & {
      __workshopTavernFixture?: TavernFixture;
    }).__workshopTavernFixture;
    const context = runner?.contentWindow as
      | SlashCommandSourceWindowFixture
      | undefined;
    const commands = context?.SillyTavern?.SlashCommandParser?.commands;
    if (!fixture || !commands) {
      throw new TypeError('Tavern slash-command fixture is unavailable');
    }
    const current = commands.dymod;
    const latest = fixture.slashCommandRegistrations.at(-1);
    const previous = fixture.slashCommandRegistrations.at(-2);
    return {
      names: Object.keys(commands).sort(),
      registrations: fixture.slashCommandRegistrations.length,
      currentIsLatest: current === latest,
      currentIsPrevious: previous !== undefined && current === previous,
    };
  });
}

async function invokeWorkshopSlashCommand(page: Page): Promise<unknown> {
  return page.evaluate(async () => {
    const runner = document.querySelector<HTMLIFrameElement>(
      'iframe[data-js-slash-runner]',
    );
    const context = runner?.contentWindow as
      | SlashCommandSourceWindowFixture
      | undefined;
    const command = context?.SillyTavern?.SlashCommandParser?.commands.dymod;
    if (!command) throw new TypeError('/dymod is unavailable');
    return command.callback();
  });
}

async function readConfiguredScriptButtons(
  page: Page,
): Promise<ScriptButtonFixture[]> {
  return page.evaluate(() => {
    const fixture = (window as typeof window & {
      __workshopTavernFixture?: TavernFixture;
    }).__workshopTavernFixture;
    if (!fixture) throw new TypeError('Tavern fixture is unavailable');
    return structuredClone(fixture.buttons);
  });
}

async function clickConfiguredScriptButton(
  page: Page,
  name: string,
): Promise<void> {
  await page.evaluate((buttonName) => {
    const fixture = (window as typeof window & {
      __workshopTavernFixture?: TavernFixture;
    }).__workshopTavernFixture;
    if (!fixture) throw new TypeError('Tavern fixture is unavailable');
    fixture.emitButtonClicked(buttonName);
  }, name);
}

async function installWorkshopBootstrap(
  page: Page,
  bundleUrl: string,
  options: Readonly<{ waitForPublicApiBeforeLoad?: boolean }> = {},
): Promise<void> {
  await page.evaluate(async ({ url, waitForPublicApiBeforeLoad }) => {
    type Subscription = Readonly<{ stop(): void }>;
    type FixtureState = TavernFixture & {
      cardName: string;
      bindings: { primary: string | null; additional: string[] };
      globalEvents: EventTarget;
      listeners: Map<string, Set<(...args: unknown[]) => void>>;
      regexes: unknown[];
      worldbooks: Record<string, unknown[]>;
    };
    const target = window as typeof window & {
      __workshopTavernFixture?: FixtureState;
    };
    const fixture: FixtureState = target.__workshopTavernFixture ?? {
      characterId: 'character-avatar.png',
      cardName: '桃幽',
      bindings: { primary: null, additional: [] },
      calls: {},
      globalEvents: new EventTarget(),
      listeners: new Map<string, Set<(...args: unknown[]) => void>>(),
      regexes: [],
      worldbooks: {},
      buttons: [{ name: '道渊工坊', visible: true }],
      slashCommands: {},
      slashCommandRegistrations: [],
      emitButtonClicked(name: string) {
        for (const listener of this.listeners.get(`button-event:${name}`) ?? []) {
          listener();
        }
      },
      emitChatChanged() {
        for (const listener of this.listeners.get('chat_id_changed') ?? []) {
          listener();
        }
      },
    };
    target.__workshopTavernFixture = fixture;
    fixture.listeners.clear();
    const count = (name: string) => {
      fixture.calls[name] = (fixture.calls[name] ?? 0) + 1;
    };
    const currentCharacterData = () => ({
      extensions: {
        regex_scripts: structuredClone(fixture.regexes),
        ...(fixture.bindings.primary === null
          ? {}
          : { world: fixture.bindings.primary }),
      },
    });
    let runner = document.querySelector<HTMLIFrameElement>(
      'iframe[data-js-slash-runner]',
    );
    if (!runner) {
      runner = document.createElement('iframe');
      runner.dataset.jsSlashRunner = '';
      runner.hidden = true;
      document.body.append(runner);
    }
    const runnerWindow = runner.contentWindow as Window & Record<string, unknown>;
    const bindGlobal = (name: string): void => {
      Object.defineProperty(runnerWindow, name, {
        configurable: true,
        get: () => (window as unknown as Record<string, unknown>)[name],
      });
    };
    Object.assign(runnerWindow, {
      initializeGlobal(name: string, value: unknown) {
        (window as unknown as Record<string, unknown>)[name] = value;
        fixture.globalEvents.dispatchEvent(
          new Event(`global_${name}_initialized`),
        );
      },
      waitGlobalInitialized(name: string): Promise<void> {
        if (Object.hasOwn(window, name)) {
          bindGlobal(name);
          return Promise.resolve();
        }
        return new Promise((resolve) => {
          fixture.globalEvents.addEventListener(
            `global_${name}_initialized`,
            () => {
              bindGlobal(name);
              resolve();
            },
            { once: true },
          );
        });
      },
      getCurrentCharacterId() {
        count('getCurrentCharacterId');
        return fixture.characterId;
      },
      getCurrentCharacterName() {
        count('getCurrentCharacterName');
        return fixture.cardName;
      },
      getCharWorldbookNames() {
        count('getCharWorldbookNames');
        return structuredClone(fixture.bindings);
      },
      createOrReplaceWorldbook(name: string, entries: unknown[]) {
        count('createOrReplaceWorldbook');
        fixture.worldbooks[name] = structuredClone(entries);
        setTimeout(() => {
          for (
            const listener of fixture.listeners.get('worldinfo_updated') ?? []
          ) {
            listener(name, structuredClone(fixture.worldbooks[name]));
          }
        });
      },
      builtin: {
        saveSettings: async () => undefined,
      },
      eventOn(
        event: string,
        listener: (...args: unknown[]) => void,
      ): Subscription {
        count('eventOn');
        const isConfiguredButtonEvent = event.startsWith('button-event:')
          && fixture.buttons.some((button) => (
            `button-event:${button.name}` === event
          ));
        if (
          event !== 'chat_id_changed'
          && event !== 'worldinfo_updated'
          && !isConfiguredButtonEvent
        ) {
          throw new Error('Unexpected fixture event');
        }
        const listeners = fixture.listeners.get(event) ?? new Set();
        listeners.add(listener);
        fixture.listeners.set(event, listeners);
        return {
          stop() {
            count('stop');
            listeners.delete(listener);
            if (listeners.size === 0) fixture.listeners.delete(event);
          },
        };
      },
      eventRemoveListener(
        event: string,
        listener: (...args: unknown[]) => void,
      ) {
        count('eventRemoveListener');
        const listeners = fixture.listeners.get(event);
        listeners?.delete(listener);
        if (listeners?.size === 0) fixture.listeners.delete(event);
      },
      setCurrentCharLorebooks(input: unknown) {
        count('setCurrentCharLorebooks');
        if (
          typeof input !== 'object'
          || input === null
          || !Array.isArray((input as { additional?: unknown }).additional)
        ) {
          throw new TypeError('Invalid character Worldbook bindings');
        }
        fixture.bindings.additional = structuredClone(
          (input as { additional: string[] }).additional,
        );
      },
      getButtonEvent(name: string) {
        count('getButtonEvent');
        return `button-event:${name}`;
      },
      SillyTavern: {
        SlashCommandParser: {
          commands: fixture.slashCommands,
          addCommandObject(command: SlashCommandFixture) {
            count('addCommandObject');
            fixture.slashCommands[command.name] = command;
            fixture.slashCommandRegistrations.push(command);
          },
        },
        SlashCommand: {
          fromProps(properties: SlashCommandFixture) {
            count('fromProps');
            return { ...properties };
          },
        },
        getContext() {
          const characterData = currentCharacterData();
          return {
            characterId: 0,
            characters: [{
              avatar: fixture.characterId,
              data: characterData,
              json_data: JSON.stringify(characterData),
            }],
            extensionSettings: {
              disabledExtensions: [],
              character_allowed_regex: [fixture.characterId],
              preset_allowed_regex: {},
              regex: [],
            },
            getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
            getPresetManager: () => null,
            writeExtensionFieldBulk: async () => ({
              updated: [],
              skipped: [],
              failed: [],
            }),
          };
        },
      },
      async fetch(input: RequestInfo | URL, init?: RequestInit) {
        const inputUrl = typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
        const pathname = new URL(inputUrl, window.location.href).pathname;
        const body = typeof init?.body === 'string'
          ? JSON.parse(init.body) as { name?: unknown }
          : {};
        let ok = true;
        let value: unknown;
        if (pathname === '/api/characters/get') {
          value = {
            data: currentCharacterData(),
          };
        } else if (pathname === '/api/settings/get') {
          value = {
            settings: JSON.stringify({
              world_info_settings: {
                world_info: {
                  charLore: [{
                    name: fixture.characterId.replace(/\.[^/.]+$/u, ''),
                    extraBooks: fixture.bindings.additional,
                  }],
                },
              },
            }),
            world_names: Object.keys(fixture.worldbooks),
          };
        } else if (pathname === '/api/worldinfo/get') {
          value = typeof body.name === 'string'
            ? fixture.worldbooks[body.name] ?? []
            : [];
        } else {
          ok = false;
          value = { error: 'Unexpected Tavern fixture route' };
        }
        return {
          ok,
          json: async () => structuredClone(value),
        };
      },
    });
    if (waitForPublicApiBeforeLoad) {
      fixture.publicApiWait = (
        runnerWindow.waitGlobalInitialized as (name: string) => Promise<void>
      )('DaoyuanWorkshopAPI');
    }
    const runnerDocument = runner.contentDocument;
    if (!runnerDocument) throw new Error('Missing JS-Slash-Runner document');
    const script = runnerDocument.createElement('script');
    script.type = 'module';
    script.src = url;
    await new Promise<void>((resolve, reject) => {
      script.addEventListener('load', () => resolve(), { once: true });
      script.addEventListener(
        'error',
        () => reject(new Error('Workshop bootstrap failed to load')),
        { once: true },
      );
      runnerDocument.head.append(script);
    });
  }, { url: bundleUrl, ...options });
}

async function invokeCachedWorkshopControllerInstall(
  page: Page,
  controllerUrl: string,
): Promise<void> {
  await page.evaluate(async (url) => {
    const controller = await import(url) as Readonly<{
      installWorkshopTavernController(): unknown;
    }>;
    controller.installWorkshopTavernController();
  }, controllerUrl);
}

async function readWorkshopApiDiscovery(
  page: Page,
  timing: 'early' | 'late',
) {
  return page.evaluate(async (selectedTiming) => {
    const fixture = (window as typeof window & {
      __workshopTavernFixture?: TavernFixture;
    }).__workshopTavernFixture;
    const runner = document.querySelector<HTMLIFrameElement>(
      'iframe[data-js-slash-runner]',
    );
    if (!fixture || !runner?.contentWindow) {
      throw new TypeError('JS-Slash-Runner fixture is unavailable');
    }
    const runnerWindow = runner.contentWindow as Window & Record<string, unknown>;
    if (selectedTiming === 'early') {
      await fixture.publicApiWait;
    } else {
      delete runnerWindow.DaoyuanWorkshopAPI;
      await (
        runnerWindow.waitGlobalInitialized as (name: string) => Promise<void>
      )('DaoyuanWorkshopAPI');
    }
    const parentApi = (window as unknown as Record<string, unknown>)
      .DaoyuanWorkshopAPI;
    const api = runnerWindow.DaoyuanWorkshopAPI;
    return {
      exact: api === parentApi,
      frozen: typeof api === 'object'
        && api !== null
        && Object.isFrozen(api),
      keys: typeof api === 'object' && api !== null
        ? Object.keys(api).sort()
        : [],
      ownsImages: typeof api === 'object'
        && api !== null
        && Object.hasOwn(api, 'images'),
    };
  }, timing);
}

async function readWorkshopRuntimeMounts(page: Page) {
  return page.evaluate(() => {
    const target = window as typeof window & {
      __DaoyuanWorkshopRuntime__?: unknown;
      DaoyuanWorkshopAPI?: unknown;
      DaoYuanWorkshop?: unknown;
      workshop?: unknown;
    };
    return {
      runtime: target.__DaoyuanWorkshopRuntime__ !== undefined,
      publicApi: target.DaoyuanWorkshopAPI !== undefined,
      legacyRuntime: target.DaoYuanWorkshop !== undefined,
      legacyCharacters: target.workshop !== undefined,
    };
  });
}

async function readWorkshopImagesErrorCode(
  page: Page,
  source: 'current' | 'initial',
): Promise<unknown> {
  return page.evaluate(async (selectedSource) => {
    const target = window as typeof window & {
      __workshopTavernFixture?: TavernFixture;
    };
    const runner = document.querySelector<HTMLIFrameElement>(
      'iframe[data-js-slash-runner]',
    );
    const api = selectedSource === 'initial'
      ? target.__workshopTavernFixture?.initialPublicApi
      : (runner?.contentWindow as (Window & Record<string, unknown>) | null)
        ?.DaoyuanWorkshopAPI;
    if (
      typeof api !== 'object'
      || api === null
      || !('getImages' in api)
      || typeof api.getImages !== 'function'
    ) {
      throw new TypeError('Daoyuan Workshop API is unavailable');
    }
    const getImages = (
      api as Readonly<{ getImages(): Promise<unknown> }>
    ).getImages;
    try {
      await getImages();
      return undefined;
    } catch (error) {
      return typeof error === 'object' && error !== null && 'code' in error
        ? error.code
        : undefined;
    }
  }, source);
}

async function readWorkshopEntryResult(
  page: Page,
  source: 'current' | 'initial',
): Promise<Readonly<{
  status: 'ok';
  value: unknown;
}> | Readonly<{
  status: 'error';
  code: unknown;
}>> {
  return page.evaluate(async (selectedSource) => {
    const target = window as typeof window & {
      __workshopTavernFixture?: TavernFixture;
    };
    const runner = document.querySelector<HTMLIFrameElement>(
      'iframe[data-js-slash-runner]',
    );
    const api = selectedSource === 'initial'
      ? target.__workshopTavernFixture?.initialPublicApi
      : (runner?.contentWindow as (Window & Record<string, unknown>) | null)
        ?.DaoyuanWorkshopAPI;
    if (
      typeof api !== 'object'
      || api === null
      || !('getEntry' in api)
      || typeof api.getEntry !== 'function'
    ) {
      throw new TypeError('Daoyuan Workshop API is unavailable');
    }
    const getEntry = (
      api as Readonly<{ getEntry(): Promise<unknown> }>
    ).getEntry;
    try {
      return {
        status: 'ok' as const,
        value: await getEntry(),
      };
    } catch (error) {
      return {
        status: 'error' as const,
        code: typeof error === 'object' && error !== null && 'code' in error
          ? error.code
          : undefined,
      };
    }
  }, source);
}

async function readWorkshopFixtureCalls(
  page: Page,
): Promise<Record<string, number>> {
  return page.evaluate(() => {
    const fixture = (window as typeof window & {
      __workshopTavernFixture?: TavernFixture;
    }).__workshopTavernFixture;
    if (!fixture) throw new TypeError('Tavern fixture is unavailable');
    return structuredClone(fixture.calls);
  });
}

async function openWorkshopThroughPublicApi(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const runner = document.querySelector<HTMLIFrameElement>(
      'iframe[data-js-slash-runner]',
    );
    if (!runner?.contentWindow) {
      throw new TypeError('JS-Slash-Runner fixture is unavailable');
    }
    const runnerWindow = runner.contentWindow as Window & Record<string, unknown>;
    await (
      runnerWindow.waitGlobalInitialized as (name: string) => Promise<void>
    )('DaoyuanWorkshopAPI');
    const publicApi = runnerWindow.DaoyuanWorkshopAPI as
      | { open(): void }
      | undefined;
    if (!publicApi) throw new TypeError('Daoyuan Workshop API is unavailable');
    const { open } = publicApi;
    open();
  });
}

test('JS-Slash-Runner /dymod and configured button open the latest runtime', async ({
  baseURL,
  page,
}) => {
  if (!baseURL) throw new Error('Playwright base URL is unavailable');
  await page.goto(`${hostServer.origin}/tavern-host`);
  const composedOrigin = new URL(baseURL).origin;
  const workshopOrigin = process.env.WORKSHOP_E2E_ORIGIN ?? composedOrigin;
  const scriptsOrigin = process.env.SCRIPTS_E2E_ORIGIN ?? composedOrigin;
  const bootstrapUrl = new URL(
    '/scripts/prod/latest/daoyuan-workshop.min.js',
    scriptsOrigin,
  );

  bootstrapUrl.search = '?fixture=1';
  await installWorkshopBootstrap(page, bootstrapUrl.toString(), {
    waitForPublicApiBeforeLoad: true,
  });
  await expect.poll(() => readWorkshopSlashCommandState(page)).toEqual({
    names: ['dymod'],
    registrations: 1,
    currentIsLatest: true,
    currentIsPrevious: false,
  });
  expect(await readConfiguredScriptButtons(page)).toEqual([
    { name: '道渊工坊', visible: true },
  ]);
  const cachedControllerUrl = bootstrapUrl.toString().replace(
    'daoyuan-workshop.min.js',
    'daoyuan-workshop-controller.min.js',
  );
  await expect.poll(() => readWorkshopApiDiscovery(page, 'early')).toEqual({
    exact: true,
    frozen: true,
    keys: ['getEntry', 'getImages', 'open'],
    ownsImages: false,
  });
  expect(await readWorkshopApiDiscovery(page, 'late')).toEqual({
    exact: true,
    frozen: true,
    keys: ['getEntry', 'getImages', 'open'],
    ownsImages: false,
  });
  const firstEntryResult = await readWorkshopEntryResult(page, 'current');
  expect(firstEntryResult).toEqual({
    status: 'ok',
    value: {
      schemaVersion: 1,
      data: {
        revision: expect.any(Number),
        workshopOrigin,
        entries: [],
      },
    },
  });
  const callsAfterFirstEntryRead = await readWorkshopFixtureCalls(page);
  expect(await readWorkshopEntryResult(page, 'current')).toEqual(
    firstEntryResult,
  );
  expect(await readWorkshopFixtureCalls(page)).toEqual(
    callsAfterFirstEntryRead,
  );
  expect(await readWorkshopImagesErrorCode(page, 'current')).toBe(
    'WORKSHOP_IMAGES_EMPTY',
  );
  await page.evaluate(() => {
    const target = window as typeof window & {
      __workshopTavernFixture: TavernFixture;
      DaoyuanWorkshopAPI?: unknown;
    };
    target.__workshopTavernFixture.initialPublicApi =
      target.DaoyuanWorkshopAPI;
  });
  bootstrapUrl.search = '?fixture=2';
  await installWorkshopBootstrap(page, bootstrapUrl.toString());
  await expect.poll(() => readWorkshopSlashCommandState(page)).toEqual({
    names: ['dymod'],
    registrations: 2,
    currentIsLatest: true,
    currentIsPrevious: false,
  });
  expect(await readWorkshopRuntimeMounts(page)).toEqual({
    runtime: true,
    publicApi: true,
    legacyRuntime: false,
    legacyCharacters: false,
  });

  await openWorkshopThroughPublicApi(page);
  const modal = page.locator('#daoyuan-workshop-modal');
  const workshopFrame = modal.locator('iframe[title="道渊工坊"]');
  await expect(modal).toBeVisible();
  await expect(workshopFrame).toHaveCount(1);
  const workshopFrameUrl = new URL(
    await workshopFrame.getAttribute('src') ?? 'about:blank',
  );
  expect(`${workshopFrameUrl.origin}${workshopFrameUrl.pathname}`).toBe(
    `${workshopOrigin}/workshop/configurations`,
  );
  expect(workshopFrameUrl.searchParams.get('tavernSurface')).toBe('1');
  expect(workshopFrameUrl.searchParams.get('theme')).toMatch(/^(?:dark|light)$/u);
  const dialogBounds = await modal.locator('[role="dialog"]').boundingBox();
  expect(dialogBounds?.width).toBe(page.viewportSize()?.width);
  expect(dialogBounds?.height).toBe(page.viewportSize()?.height);

  const surface = page.frameLocator(
    '#daoyuan-workshop-modal iframe[title="道渊工坊"]',
  );
  const pageCloseButton = surface.getByRole('button', {
    name: /Tavern 已连接.*关闭 Workshop/u,
  });
  await expect(pageCloseButton).toBeVisible();
  const captureAction = surface.getByRole('button', {
    name: '读取当前角色',
    exact: true,
  });
  await expect(captureAction).toHaveCount(1);
  await expect(captureAction).toBeVisible();
  const configurationHeading = surface.getByRole('heading', {
    level: 1,
    name: /配置/u,
  });
  await expect(configurationHeading).toHaveCount(1);
  await expect(configurationHeading).toBeVisible();
  await expect(modal.getByRole('status')).toBeHidden();
  await expect(modal.getByRole('button', { name: '关闭', exact: true }))
    .toBeHidden();

  bootstrapUrl.search = '?fixture=3';
  await installWorkshopBootstrap(page, bootstrapUrl.toString());
  await expect.poll(() => readWorkshopSlashCommandState(page)).toEqual({
    names: ['dymod'],
    registrations: 3,
    currentIsLatest: true,
    currentIsPrevious: false,
  });
  await expect(workshopFrame).toHaveCount(0);
  await expect(modal).toContainText('控制器已重新加载');
  await modal.getByRole('button', { name: '重新加载' }).click();
  await expect(workshopFrame).toHaveCount(1);
  await expect(pageCloseButton).toBeVisible();

  await page.evaluate(() => {
    const fixture = (window as typeof window & {
      __workshopTavernFixture: TavernFixture;
    }).__workshopTavernFixture;
    fixture.characterId = 'other-character.png';
    fixture.emitChatChanged();
  });
  await expect(modal).toContainText('当前角色已切换');
  await modal.getByRole('button', { name: '加载当前角色' }).click();
  await expect(workshopFrame).toHaveCount(1);
  await expect(pageCloseButton).toBeVisible();

  await pageCloseButton.click();
  await expect(modal).toBeHidden();
  await expect(workshopFrame).toHaveCount(0);
  await clickConfiguredScriptButton(page, '道渊工坊');
  await expect(modal).toBeVisible();
  await expect(pageCloseButton).toBeVisible();
  await pageCloseButton.click();
  await expect(modal).toBeHidden();
  expect(await invokeWorkshopSlashCommand(page)).toBe('');
  await expect(page.locator('#chat')).toHaveText('Tavern fixture chat');
  await expect(modal).toBeVisible();
  await expect(pageCloseButton).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();

  await page.evaluate(() => {
    const runtime = (window as typeof window & {
      __DaoyuanWorkshopRuntime__?: { uninstall(): void };
    }).__DaoyuanWorkshopRuntime__;
    if (!runtime) throw new TypeError('Workshop Runtime is unavailable');
    runtime.uninstall();
  });
  await expect(page.locator('#daoyuan-workshop-modal')).toHaveCount(0);
  await expect(page.locator('#daoyuan-workshop-host-styles')).toHaveCount(0);
  expect(await readWorkshopRuntimeMounts(page)).toEqual({
    runtime: false,
    publicApi: false,
    legacyRuntime: false,
    legacyCharacters: false,
  });
  expect(await readWorkshopImagesErrorCode(page, 'initial')).toBe(
    'WORKSHOP_API_STALE',
  );
  expect(await readWorkshopEntryResult(page, 'initial')).toEqual({
    status: 'error',
    code: 'WORKSHOP_API_STALE',
  });

  await invokeCachedWorkshopControllerInstall(page, cachedControllerUrl);
  expect(await readWorkshopRuntimeMounts(page)).toEqual({
    runtime: true,
    publicApi: false,
    legacyRuntime: false,
    legacyCharacters: false,
  });

  bootstrapUrl.search = '?fixture=4';
  await installWorkshopBootstrap(page, bootstrapUrl.toString());
  await expect.poll(() => readWorkshopRuntimeMounts(page)).toEqual({
    runtime: true,
    publicApi: true,
    legacyRuntime: false,
    legacyCharacters: false,
  });
  expect(await readWorkshopApiDiscovery(page, 'late')).toEqual({
    exact: true,
    frozen: true,
    keys: ['getEntry', 'getImages', 'open'],
    ownsImages: false,
  });
  expect(await page.evaluate(() => {
    const target = window as typeof window & {
      __workshopTavernFixture: TavernFixture;
      DaoyuanWorkshopAPI?: unknown;
    };
    return target.__workshopTavernFixture.initialPublicApi
      !== target.DaoyuanWorkshopAPI;
  })).toBe(true);
  expect(await readWorkshopSlashCommandState(page)).toEqual({
    names: ['dymod'],
    registrations: 4,
    currentIsLatest: true,
    currentIsPrevious: false,
  });
  expect(await readConfiguredScriptButtons(page)).toEqual([
    { name: '道渊工坊', visible: true },
  ]);
  await clickConfiguredScriptButton(page, '道渊工坊');
  await expect(page.locator('#chat')).toHaveText('Tavern fixture chat');
  await expect(page.locator('#daoyuan-workshop-modal')).toBeVisible();
});
