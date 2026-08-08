import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  materializeModalCatalogAssets,
  materializeModalRouteDescriptors,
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

  it('fails closed for duplicate, oversized, or escaped asset paths', () => {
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

  it('materializes private route descriptors under their own namespace', () => {
    const root = temporaryDirectory();
    const asset = {
      pathname: '/_daoyuan/modal-descriptor/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0.json',
      body: '{"schemaVersion":1,"data":{}}',
    };

    materializeModalRouteDescriptors([asset], [root]);

    expect(fs.readFileSync(
      path.join(root, 'v53', 'characters', '林若悠.json'),
      'utf8',
    )).toBe(asset.body);
    expect(() => materializeModalRouteDescriptors([{
      ...asset,
      pathname: '/_daoyuan/modal-descriptor/../../private.json',
    }], [root])).toThrow('escaped its target root');
  });
});
