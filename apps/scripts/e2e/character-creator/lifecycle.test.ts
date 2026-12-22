// @vitest-environment node
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';

import { prepareTavernFixture } from './fixture';
import { cleanFixture, createFixture, FixtureConflictError, fixtureStatus, portIsFree, startFixture, stopFixture } from './lifecycle';

/**
 * A stand-in SillyTavern 1.19.0 tree whose `server.js` serves `public/` on
 * the configured port, so the lifecycle runs real detached hosts without
 * installing Tavern. The fixture's own preparation code runs unchanged.
 */
const STATIC_SERVER = `
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
createServer(async (request, response) => {
  try {
    const body = await readFile(path.join(__dirname, 'public', decodeURIComponent(new URL(request.url, 'http://x').pathname)));
    response.writeHead(200, { 'content-type': 'application/json' }).end(body);
  } catch { response.writeHead(404).end(); }
}).listen(port, '127.0.0.1');
`;

let workspace: string;
const fixtures: string[] = [];

const scenario = { firstText: '开场', generatedFirstText: '生成', openingLocation: '青云' };

async function sources(serverScript = STATIC_SERVER) {
  const tavern = path.join(workspace, 'tavern');
  for (const directory of ['src', 'public', 'default/content']) await mkdir(path.join(tavern, directory), { recursive: true });
  await writeFile(path.join(tavern, 'package.json'), JSON.stringify({ name: 'sillytavern', version: '1.19.0', dependencies: {} }));
  await writeFile(path.join(tavern, 'server.js'), serverScript);
  for (const file of ['webpack.config.js', 'plugins.js']) await writeFile(path.join(tavern, file), '');
  await writeFile(path.join(tavern, 'default/content/settings.json'), JSON.stringify({ power_user: {}, oai_settings: {}, extension_settings: {} }));
  const dependencies = path.join(workspace, 'dependencies');
  await mkdir(path.join(dependencies, 'node_modules'), { recursive: true });
  await writeFile(path.join(dependencies, 'package.json'), JSON.stringify({ version: '1.19.0' }));
  const helper = path.join(workspace, 'helper');
  for (const directory of ['dist', 'lib', 'i18n']) await mkdir(path.join(helper, directory), { recursive: true });
  await writeFile(path.join(helper, 'manifest.json'), JSON.stringify({ version: '4.11.2' }));
  const scenarioPath = path.join(workspace, 'scenario.json');
  await writeFile(scenarioPath, JSON.stringify(scenario));
  return { tavernSource: tavern, helperSource: helper, dependencies: path.join(dependencies, 'node_modules'), scenarioPath };
}

async function listen(server: Server): Promise<number> {
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  return (server.address() as { port: number }).port;
}

async function freeLoopbackPort(): Promise<number> {
  await using probe = createServer();
  return await listen(probe);
}

const options = { readyTimeoutMs: 30_000 };

async function createFixtureOnEphemeralPort(input: Awaited<ReturnType<typeof sources>>, retryConflict = () => true) {
  for (let attempt = 1; ; attempt++) {
    const port = await freeLoopbackPort();
    try {
      const { status } = await createFixture({ ...input, port }, options);
      fixtures.push(status.manifestPath);
      return { status, port };
    } catch (error) {
      if (!(error instanceof FixtureConflictError) || attempt === 5 || !retryConflict()) throw error;
    }
  }
}

function occupiedPort(port: number, owner: string) {
  return { constructor: FixtureConflictError, message: expect.stringContaining(`Port ${port} is occupied by ${owner}`) };
}

function externalHost(sentinel: string, instanceId?: string) {
  return createServer((request, response) => {
    if (request.url === '/sentinel') response.end(sentinel);
    else if (request.url === '/opening-e2e/identity.json' && instanceId) {
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ kind: 'daoyuan-opening-isolated-tavern', instanceId }));
    } else response.writeHead(404).end();
  });
}

async function readSentinel(port: number) {
  const response = await fetch(`http://127.0.0.1:${port}/sentinel`);
  return response.text();
}

// The child contacts this gate after the preflight checks. A release request
// completes only once the competing listener has given up the port.
async function startWithLateCompetitor(serverScript: string) {
  const blocker = externalHost('late owner', 'late-owner-instance');
  onTestFinished(async () => {
    if (blocker.listening) await blocker[Symbol.asyncDispose]();
  });
  let root = '';
  let port = 0;
  await using gate = createServer((request, response) => {
    if (request.url === '/release') {
      blocker.close(() => response.end());
      return;
    }
    root = decodeURIComponent(request.url!.slice(1));
    fixtures.push(path.join(root, 'fixture.json'));
    port = Number(request.headers['x-tavern-port']);
    blocker.once('error', () => response.destroy());
    blocker.listen(port, '127.0.0.1', () => response.end());
  });
  const gatePort = await listen(gate);
  const input = await sources(`
    const root = require('node:path').dirname(__dirname);
    const targetPort = Number(process.argv[process.argv.indexOf('--port') + 1]);
    const gate = 'http://127.0.0.1:${gatePort}';
    const claimPort = () => fetch(gate + '/' + encodeURIComponent(root), { headers: { 'x-tavern-port': targetPort } });
    const releasePort = () => fetch(gate + '/release');
    ${serverScript}
  `);
  const error = await createFixtureOnEphemeralPort(input, () => !root).then(
    () => { throw new Error('Expected the fixture startup to fail'); },
    (failure: unknown) => failure,
  );
  return { error, root, port };
}

beforeAll(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'daoyuan-fixture-lifecycle-'));
});

afterAll(async () => {
  for (const manifest of fixtures) await cleanFixture(manifest).catch(() => undefined);
  await rm(workspace, { recursive: true, force: true });
});

describe('Tavern fixture lifecycle', () => {
  it('refuses a manifest whose directories are not a disposable fixture\'s', async () => {
    const { status } = await createFixtureOnEphemeralPort(await sources());
    const manifest: unknown = JSON.parse(await readFile(status.manifestPath, 'utf8'));
    const refused = path.join(workspace, 'refused.json');
    for (const change of [{ root: workspace, runtime: path.join(workspace, 'runtime'), data: path.join(workspace, 'data') }, { data: workspace }]) {
      await writeFile(refused, JSON.stringify(Object.assign({}, manifest, change)));
      await expect(fixtureStatus(refused)).rejects.toThrow('Expected an isolated opening fixture.');
    }
  });

  it('runs independent fixtures side by side, restarts one with its data and cleans only that one', async () => {
    const input = await sources();
    const { status: first, port: firstPort } = await createFixtureOnEphemeralPort(input);
    const { status: second, port: secondPort } = await createFixtureOnEphemeralPort(input);

    expect(first).toMatchObject({ ready: true, port: firstPort, pinned: { tavern: '1.19.0', helper: '4.11.2' }, installed: { tavern: '1.19.0', helper: '4.11.2' } });
    expect(second).toMatchObject({ ready: true, port: secondPort });
    expect(second.instanceId).not.toBe(first.instanceId);
    expect(second.root).not.toBe(first.root);

    // Restarting keeps the selected fixture's identity and data.
    const sentinel = path.join(first.dataRoot, 'default-user', 'sentinel.json');
    await writeFile(sentinel, '{"kept":true}');
    expect(await stopFixture(first.manifestPath)).toMatchObject({ stopped: true, status: { ready: false, served: { reachable: false } } });
    expect(await portIsFree(firstPort)).toBe(true);
    expect((await fixtureStatus(second.manifestPath)).ready).toBe(true);
    const restarted = await startFixture(first.manifestPath, options);
    expect(restarted).toMatchObject({ reused: false, status: { ready: true, instanceId: first.instanceId } });
    expect(await readFile(sentinel, 'utf8')).toBe('{"kept":true}');
    expect(await startFixture(first.manifestPath, options)).toMatchObject({ reused: true });

    // Cleaning one fixture leaves the other running and its files intact.
    await cleanFixture(first.manifestPath);
    await expect(stat(first.root)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await fixtureStatus(second.manifestPath)).toMatchObject({ ready: true, host: { running: true } });
    await expect(stat(input.tavernSource)).resolves.toBeTruthy();
  }, 120_000);

  it('refuses an occupied port and a port serving another instance without touching that host', async () => {
    const input = await sources();
    const ownerInstanceId = 'owner-instance';
    await using owner = externalHost('owner', ownerInstanceId);
    const port = await listen(owner);
    const other = await prepareTavernFixture(input.dependencies, 'http://127.0.0.1:0/v1', scenario, { ...input, port });
    const otherManifest = path.join(other.root, 'fixture.json');
    fixtures.push(otherManifest);
    const conflict = occupiedPort(port, `fixture instance ${ownerInstanceId}`);

    await expect(createFixture({ ...input, port }, options)).rejects.toMatchObject(conflict);
    expect(await fixtureStatus(otherManifest)).toMatchObject({ ready: false, served: { reachable: true, kind: other.kind, instanceId: ownerInstanceId } });
    await expect(startFixture(otherManifest, options)).rejects.toMatchObject(conflict);
    expect(await stopFixture(otherManifest)).toMatchObject({ stopped: false });
    expect(await readSentinel(port)).toBe('owner');

    await using blocker = externalHost('blocker');
    const blockedPort = await listen(blocker);
    await expect(createFixture({ ...input, port: blockedPort }, options)).rejects.toMatchObject(occupiedPort(blockedPort, 'another process'));
    expect(await readSentinel(blockedPort)).toBe('blocker');
  });

  it('cleans a new fixture when another listener wins the bind after the startup checks', async () => {
    const { error, root, port } = await startWithLateCompetitor(`claimPort().then(() => { ${STATIC_SERVER} });`);
    expect(error).toMatchObject(occupiedPort(port, 'fixture instance late-owner-instance'));
    expect(await readSentinel(port)).toBe('late owner');
    await expect(stat(root)).rejects.toMatchObject({ code: 'ENOENT' });
  }, 60_000);

  it('recognizes a bind conflict after the competing listener releases the port', async () => {
    const { error, root, port } = await startWithLateCompetitor(`
      claimPort().then(() => {
        require('node:net').createServer().once('error', async (error) => {
          console.error(error.message);
          await releasePort();
          process.exitCode = 1;
        }).listen(targetPort, '127.0.0.1');
      });
    `);
    expect(error).toMatchObject({ constructor: FixtureConflictError, message: expect.stringContaining(`Port ${port} was occupied during startup`) });
    await expect(stat(root)).rejects.toMatchObject({ code: 'ENOENT' });
  }, 60_000);

  it('retains diagnostics when another listener claims the port after an unrelated startup crash', async () => {
    const { error, root, port } = await startWithLateCompetitor(`
      process.once('uncaughtException', async (error) => {
        console.error(error.message);
        await claimPort();
        process.exitCode = 1;
      });
      throw new Error('invalid test configuration');
    `);
    expect(error).toMatchObject({ constructor: Error, message: expect.stringContaining('invalid test configuration') });
    expect(await readFile(path.join(root, 'host.log'), 'utf8')).toContain('invalid test configuration');
    expect(await readSentinel(port)).toBe('late owner');
  }, 60_000);
});
