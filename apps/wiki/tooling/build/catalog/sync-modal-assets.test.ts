import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';

import {
  materializeModalCatalogAssets,
  materializeModalAssetsManifest,
  removeRetiredModalDescriptorAssets,
  resolveModalAssetOrigin,
} from './sync-modal-assets';

const temporaryRoots: string[] = [];

function temporaryDirectory(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-modal-assets-'));
  temporaryRoots.push(directory);
  return directory;
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    fs.rmSync(root, { force: true, recursive: true });
  }
});

describe('modal Catalog static asset materialization', () => {
  it('writes the same content-addressed projection to every delivery root', () => {
    const firstRoot = temporaryDirectory();
    const secondRoot = temporaryDirectory();
    const asset = {
      pathname: `/_daoyuan/catalog-modal/v53/links.${'a'.repeat(64)}.json`,
      body: '{"schemaVersion":1,"data":{}}',
    };

    materializeModalCatalogAssets([asset], [firstRoot, secondRoot]);

    const relative = path.join('v53', `links.${'a'.repeat(64)}.json`);
    expect(fs.readFileSync(path.join(firstRoot, relative), 'utf8')).toBe(asset.body);
    expect(fs.readFileSync(path.join(secondRoot, relative), 'utf8')).toBe(asset.body);
  });

  it('removes retired descriptor assets from reused delivery roots', () => {
    const publicRoot = temporaryDirectory();
    const clientRoot = temporaryDirectory();
    const retiredFile = path.join('v53', 'characters', '林若悠.json');
    for (const root of [publicRoot, clientRoot]) {
      fs.mkdirSync(path.join(root, path.dirname(retiredFile)), { recursive: true });
      fs.writeFileSync(path.join(root, retiredFile), '{"retired":true}', 'utf8');
    }

    removeRetiredModalDescriptorAssets([publicRoot, clientRoot]);

    expect(fs.existsSync(publicRoot)).toBe(false);
    expect(fs.existsSync(clientRoot)).toBe(false);
  });

  it('fails closed for duplicate, oversized, or escaped asset paths', () => {
    // Build-time refusals are plain operator errors (no code); each phrase names its check.
    const root = temporaryDirectory();
    const asset = {
      pathname: `/_daoyuan/catalog-modal/v53/links.${'a'.repeat(64)}.json`,
      body: '{}',
    };

    expect(() => materializeModalCatalogAssets([asset, asset], [root])).toThrow(
      'Duplicate modal Catalog asset path',
    );
    expect(() => materializeModalCatalogAssets([{
      ...asset,
      body: JSON.stringify({ data: 'x'.repeat(2 * 1_024 * 1_024) }),
    }], [root])).toThrow('browser response budget');
    expect(() => materializeModalCatalogAssets([{
      pathname: '/_daoyuan/catalog-modal/../../private.json',
      body: '{}',
    }], [root])).toThrow('escaped its target root');
  });

  it('materializes the same deterministic typed manifest source', () => {
    const root = temporaryDirectory();
    const first = path.join(root, 'first.ts');
    const second = path.join(root, 'second.ts');
    const reference = {
      pathname: `/_daoyuan/catalog-modal/v53/links.${'a'.repeat(64)}.json`,
      identity: {
        sourceVersion: 'v53' as const,
        revision: `sha256:${'a'.repeat(64)}` as const,
      },
    };
    const versions = Object.fromEntries(['v52', 'v53'].map((version) => [version, {
      linksAsset: {
        ...reference,
        pathname: `/_daoyuan/catalog-modal/${version}/links.${'a'.repeat(64)}.json`,
        identity: { ...reference.identity, sourceVersion: version },
      },
      characters: {},
      aliases: {},
    }])) as never;
    const manifest = { schemaVersion: 2, routes: {}, versions } as const;

    materializeModalAssetsManifest(manifest, first);
    materializeModalAssetsManifest(manifest, second);

    const source = fs.readFileSync(first, 'utf8');
    expect(source).toBe(fs.readFileSync(second, 'utf8'));
    const compiled = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    });
    const exported = { modalAssetsManifest: undefined as unknown };
    runInNewContext(compiled.outputText, {
      exports: exported,
      require: (specifier: string) => {
        if (specifier !== 'server-only') throw new Error(`Unexpected generated import: ${specifier}`);
        return {};
      },
    });
    expect(exported.modalAssetsManifest).toEqual(manifest);
  });
});

describe('modal Catalog asset origin', () => {
  it('embeds the asset origin of the selected build provider', () => {
    const environment = {
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_ASSET_ORIGIN: 'https://cloudflare-assets.example',
      NEXT_PUBLIC_ASSET_CDN_BASE_URL: 'https://vercel-assets.example',
    };
    expect(resolveModalAssetOrigin({ ...environment, DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare' }))
      .toBe('https://cloudflare-assets.example');
    expect(resolveModalAssetOrigin({ ...environment, DAOYUAN_WIKI_PLATFORM_PROVIDER: 'vercel' }))
      .toBe('https://vercel-assets.example');
  });
});
