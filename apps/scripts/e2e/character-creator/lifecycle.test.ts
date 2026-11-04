// @vitest-environment node
import { createServer, type Server } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { cleanFixture, createFixture, fixtureStatus, portIsFree, startFixture, stopFixture } from './lifecycle';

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

async function sources() {
  const tavern = path.join(workspace, 'tavern');
  for (const directory of ['src', 'public', 'default/content']) await mkdir(path.join(tavern, directory), { recursive: true });
  await writeFile(path.join(tavern, 'package.json'), JSON.stringify({ name: 'sillytavern', version: '1.19.0', dependencies: {} }));
  await writeFile(path.join(tavern, 'server.js'), STATIC_SERVER);
  for (const file of ['webpack.config.js', 'plugins.js']) await writeFile(path.join(tavern, file), '');
  await writeFile(path.join(tavern, 'default/content/settings.json'), JSON.stringify({ power_user: {}, oai_settings: {}, extension_settings: {} }));
  const dependencies = path.join(workspace, 'dependencies');
  await mkdir(path.join(dependencies, 'node_modules'), { recursive: true });
  await writeFile(path.join(dependencies, 'package.json'), JSON.stringify({ version: '1.19.0' }));
  const helper = path.join(workspace, 'helper');
  for (const directory of ['dist', 'lib', 'i18n']) await mkdir(path.join(helper, directory), { recursive: true });
  await writeFile(path.join(helper, 'manifest.json'), JSON.stringify({ version: '4.11.2' }));
  const scenario = path.join(workspace, 'scenario.json');
  await writeFile(scenario, JSON.stringify({ firstText: '开场', generatedFirstText: '生成', openingLocation: '青云' }));
  return { tavernSource: tavern, helperSource: helper, dependencies: path.join(dependencies, 'node_modules'), scenarioPath: scenario };
}

async function freeLoopbackPort(): Promise<number> {
  const server: Server = createServer();
  await new Promise<void>((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  const { port } = server.address() as { port: number };
  await new Promise((resolvePromise) => server.close(resolvePromise));
  return port;
}

const options = { readyTimeoutMs: 30_000 };

beforeAll(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'daoyuan-fixture-lifecycle-'));
});

afterAll(async () => {
  for (const manifest of fixtures) await cleanFixture(manifest).catch(() => undefined);
  await rm(workspace, { recursive: true, force: true });
});

describe('Tavern fixture lifecycle', () => {
  it('runs independent fixtures side by side, restarts one with its data and cleans only that one', async () => {
    const input = await sources();
    const [firstPort, secondPort] = [await freeLoopbackPort(), await freeLoopbackPort()];
    const first = (await createFixture({ ...input, port: firstPort }, options)).status;
    fixtures.push(first.manifestPath);
    const second = (await createFixture({ ...input, port: secondPort }, options)).status;
    fixtures.push(second.manifestPath);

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
    const port = await freeLoopbackPort();
    const owner = (await createFixture({ ...input, port }, options)).status;
    fixtures.push(owner.manifestPath);

    await expect(createFixture({ ...input, port }, options)).rejects.toThrow(`Port ${port} is occupied by fixture instance ${owner.instanceId}`);

    // A second fixture whose recorded port is now served by the first.
    const otherPort = await freeLoopbackPort();
    const other = (await createFixture({ ...input, port: otherPort }, options)).status;
    fixtures.push(other.manifestPath);
    await stopFixture(other.manifestPath);
    const manifest = JSON.parse(await readFile(other.manifestPath, 'utf8')) as Record<string, unknown>;
    await writeFile(other.manifestPath, JSON.stringify({ ...manifest, url: `http://127.0.0.1:${port}` }));
    expect(await fixtureStatus(other.manifestPath)).toMatchObject({ ready: false, served: { reachable: true, instanceId: owner.instanceId } });
    await expect(startFixture(other.manifestPath, options)).rejects.toThrow(`occupied by fixture instance ${owner.instanceId}`);
    expect(await stopFixture(other.manifestPath)).toMatchObject({ stopped: false });
    expect(await fixtureStatus(owner.manifestPath)).toMatchObject({ ready: true, host: { running: true } });

    // A plain process on the port is reported, not attached to.
    const blocker = createServer((_request, response) => response.writeHead(404).end());
    const blockedPort = await freeLoopbackPort();
    await new Promise<void>((resolvePromise) => blocker.listen(blockedPort, '127.0.0.1', resolvePromise));
    try {
      await expect(createFixture({ ...input, port: blockedPort }, options)).rejects.toThrow('occupied by another process');
    } finally {
      await new Promise((resolvePromise) => blocker.close(resolvePromise));
    }
  }, 120_000);
});
