import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { materializePrerenderAssets } from './materialize-prerender-assets';

const temporaryRoots: string[] = [];
const encodedName = '%E6%9E%97%E8%8B%A5%E6%82%A0';
const decodedName = '林若悠';

function temporaryProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-prerender-assets-'));
  temporaryRoots.push(root);
  const source = path.join(root, 'dist/server/prerendered-routes/v53/characters');
  fs.mkdirSync(source, { recursive: true });
  fs.writeFileSync(path.join(source, `${encodedName}.html`), '<!doctype html>canonical');
  fs.writeFileSync(path.join(source, `${encodedName}.rsc`), '0:canonical-rsc');
  fs.writeFileSync(path.join(root, 'dist/server/vinext-prerender.json'), JSON.stringify({
    buildId: 'build-1',
    trailingSlash: false,
    routes: [{
      route: '/:version/characters/:name',
      path: `/v53/characters/${encodedName}`,
      status: 'rendered',
      router: 'app',
      headers: { link: '</character.webp>; rel=preload; as="image"' },
    }],
  }));
  return root;
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe('Vinext prerender asset materialization', () => {
  it('moves canonical HTML, RSC, and response metadata out of the Worker bundle', async () => {
    const projectRoot = temporaryProject();

    await expect(materializePrerenderAssets({ projectRoot })).resolves.toBe(1);

    const output = path.join(
      projectRoot,
      'dist/client/_daoyuan/prerender/v53/characters',
    );
    expect(fs.readFileSync(path.join(output, `${decodedName}.html`), 'utf8'))
      .toBe('<!doctype html>canonical');
    expect(fs.readFileSync(path.join(output, `${decodedName}.rsc`), 'utf8'))
      .toBe('0:canonical-rsc');
    expect(JSON.parse(fs.readFileSync(
      path.join(output, `${decodedName}.headers.json`),
      'utf8',
    ))).toMatchObject({
      schemaVersion: 1,
      pathname: `/v53/characters/${encodedName}`,
    });
    expect(fs.existsSync(path.join(projectRoot, 'dist/server/prerendered-routes')))
      .toBe(false);
  });

  it('fails the build when Vinext emits no canonical character artifacts', async () => {
    const projectRoot = temporaryProject();
    fs.writeFileSync(
      path.join(projectRoot, 'dist/server/vinext-prerender.json'),
      JSON.stringify({ routes: [] }),
    );

    await expect(materializePrerenderAssets({ projectRoot })).rejects.toThrow(
      'no canonical character prerender artifacts',
    );
  });
});
