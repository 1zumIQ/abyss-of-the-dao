import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { CatalogVersionRegistration } from '@daoyuan/content/versioning';
import type { VersionDefinitions } from '@daoyuan/content/versioning/card-identity';
import {
  validateCatalogVersions,
  validateGeneratedCoverage,
  validateImageDiscoveryInputs,
  validateProductionVersionFacts,
  validateRegistryAndPolicy,
} from './validate-catalog-versions';

const roots: string[] = [];
const registry: CatalogVersionRegistration[] = [
  { key: 'v49', label: '4.9', coreVersion: '4.9.0', sourceFile: 'data/cards/4.9.0/source.json' },
  { key: 'v50', label: '5.0', coreVersion: '5.0.0', sourceFile: 'data/cards/5.0.0/source.json' },
];
const policy: VersionDefinitions['catalogPolicy'] = {
  published: ['v49', 'v50'],
  default: 'v50',
  termIndexLatest: 'v50',
};

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function createProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-versions-'));
  roots.push(root);
  for (const { key, coreVersion, sourceFile } of registry) {
    const versionRoot = path.join(root, 'data', 'catalog', 'versions', key);
    fs.mkdirSync(versionRoot, { recursive: true });
    const sourcePath = path.join(root, sourceFile);
    fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
    fs.writeFileSync(sourcePath, `${JSON.stringify({
      data: { name: `《道渊》v${coreVersion}` },
    })}\n`);
    fs.writeFileSync(path.join(versionRoot, 'term-summaries.json'), '{}\n');
    fs.mkdirSync(path.join(root, 'generated', 'catalog', key), { recursive: true });
  }
  fs.writeFileSync(
    path.join(root, 'data/catalog/extraction-settings.json'),
    `${JSON.stringify({ $schema: 2, $all: { imageDiscovery: 'legacy' } })}\n`,
  );
  writeManifests(root, registry.map(({ key }) => key));
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  return root;
}

function writeManifests(root: string, keys: readonly string[]): void {
  const properties = keys.map((key) => `  ${key}: () => Promise.resolve({}),`).join('\n');
  const generatedRoot = path.join(root, 'generated', 'catalog');
  fs.mkdirSync(generatedRoot, { recursive: true });
  fs.writeFileSync(
    path.join(generatedRoot, 'index-manifest.ts'),
    `export const datasetIndexLoaders = {\n${properties}\n};\n`,
  );
  fs.writeFileSync(
    path.join(generatedRoot, 'manifest.ts'),
    [
      'datasetCharacterLoaders',
      'datasetLoreIndexLoaders',
      'datasetLoreLoaders',
      'datasetFortuneIndexLoaders',
      'termSummaryLoaders',
    ].map((name) => `export const ${name} = {\n${properties}\n};`).join('\n'),
  );
}

describe('Catalog version validator', () => {
  it('accepts coherent registry, policy, input, generated, and source facts', () => {
    const root = createProject();
    expect(validateCatalogVersions({ projectRoot: root, registry, policy })).toEqual([]);
  });

  it('rejects duplicate identity and source paths plus invalid ordering', () => {
    const root = createProject();
    const invalid = [
      registry[1]!,
      {
        ...registry[0]!,
        key: 'v50',
        label: '5.0',
        coreVersion: '5.0.0',
        sourceFile: 'data/cards/4.9.0/../5.0.0/source.json',
      },
    ];
    const errors = validateRegistryAndPolicy(root, invalid, policy);
    expect(errors).toEqual(expect.arrayContaining([
      expect.stringContaining('Registry key is duplicated'),
      expect.stringContaining('Registry label is duplicated'),
      expect.stringContaining('Registry core version is duplicated'),
      expect.stringContaining('Registry source path is duplicated'),
      expect.stringContaining('ordered old-to-new'),
    ]));
  });

  it('requires canonical SemVer core versions and orders them by SemVer precedence', () => {
    const root = createProject();
    const invalidCoreVersion = registry.map((entry) => (
      entry.key === 'v49' ? { ...entry, coreVersion: '4.9' } : entry
    ));
    expect(validateRegistryAndPolicy(root, invalidCoreVersion, policy)).toEqual(
      expect.arrayContaining([expect.stringContaining('Registry core version is invalid: 4.9')]),
    );

    const numericOrder = [
      { ...registry[0]!, key: 'v59', label: '5.9', coreVersion: '5.9.0' },
      { ...registry[1]!, key: 'v510', label: '5.10', coreVersion: '5.10.0' },
    ];
    expect(validateRegistryAndPolicy(root, numericOrder, {
      published: ['v59', 'v510'],
      default: 'v510',
      termIndexLatest: 'v510',
    })).not.toEqual(expect.arrayContaining([
      expect.stringContaining('Registry must be ordered old-to-new'),
    ]));

    expect(validateRegistryAndPolicy(root, [...numericOrder].reverse(), {
      published: ['v510', 'v59'],
      default: 'v59',
      termIndexLatest: 'v59',
    })).toEqual(expect.arrayContaining([
      'Registry must be ordered old-to-new: v510 precedes v59',
    ]));
  });

  it('requires source data.name to identify the registered core version', () => {
    const root = createProject();
    fs.writeFileSync(
      path.join(root, 'data/cards/4.9.0/source.json'),
      `${JSON.stringify({ data: { name: '《道渊》4.9版本' } })}\n`,
    );
    fs.writeFileSync(
      path.join(root, 'data/cards/5.0.0/source.json'),
      `${JSON.stringify({ data: { name: '《道渊》v5.1' } })}\n`,
    );

    expect(validateRegistryAndPolicy(root, registry, policy)).toEqual(expect.arrayContaining([
      'Catalog source core version mismatch for v50: expected 5.0.0, received 5.1.0',
    ]));
  });

  it('rejects missing, malformed, prerelease, and build source versions', () => {
    const root = createProject();
    for (const name of [
      'not a DaoYuan card 4.9',
      '《道渊》v4.9.0-beta.1',
      '《道渊》v4.9.0+build.1',
    ]) {
      fs.writeFileSync(
        path.join(root, 'data/cards/4.9.0/source.json'),
        `${JSON.stringify({ data: { name } })}\n`,
      );
      expect(validateRegistryAndPolicy(root, registry, policy)).toContain(
        'Catalog source data.name has no canonical DaoYuan core version: v49',
      );
    }
  });

  it('rejects invalid keys', () => {
    const root = createProject();
    expect(validateRegistryAndPolicy(root, [
      registry[0]!,
      { ...registry[1]!, key: '../v50' },
    ], policy)).toContain('Registry key is invalid: ../v50');
  });

  it('rejects source files outside the fixed cards root and absolute paths', () => {
    const root = createProject();
    for (const sourceFile of [
      'data/cards/../catalog/outside.json',
      'data/cards-other/source.json',
      '../outside.json',
      path.join(root, 'data/cards/4.9.0/source.json'),
    ]) {
      expect(validateRegistryAndPolicy(root, [
        { ...registry[0]!, sourceFile },
        registry[1]!,
      ], policy)).toEqual(expect.arrayContaining([
        expect.stringContaining('source file must be package-relative within data/cards'),
      ]));
    }
  });

  it('rejects policy keys that are unknown, out of order, or not published', () => {
    const root = createProject();
    expect(validateRegistryAndPolicy(root, registry, {
      published: ['v50', 'v49', 'v99'],
      default: 'v99',
      termIndexLatest: 'v49',
    })).toEqual(expect.arrayContaining([
      expect.stringContaining('preserve Registry old-to-new order'),
      expect.stringContaining('unregistered version: v99'),
      expect.stringContaining('default is not registered'),
    ]));

    expect(validateRegistryAndPolicy(root, registry, {
      published: ['v49'],
      default: 'v50',
      termIndexLatest: 'v50',
    })).toEqual(expect.arrayContaining([
      expect.stringContaining('default is not published'),
      expect.stringContaining('termIndexLatest is not published'),
    ]));
  });

  it('requires source and term summaries', () => {
    const root = createProject();
    fs.rmSync(path.join(root, 'data/cards/4.9.0/source.json'));
    fs.rmSync(path.join(root, 'data/catalog/versions/v50/term-summaries.json'));
    expect(validateRegistryAndPolicy(root, registry, policy)).toEqual(expect.arrayContaining([
      expect.stringContaining('Missing Catalog source'),
      expect.stringContaining('Missing Catalog term summaries'),
    ]));
  });

  it('requires a valid tracked images snapshot for images-json discovery', () => {
    const root = createProject();
    fs.writeFileSync(
      path.join(root, 'data/catalog/extraction-settings.json'),
      `${JSON.stringify({
        $schema: 2,
        $all: { imageDiscovery: 'legacy' },
        v50: { imageDiscovery: 'images-json' },
      })}\n`,
    );
    expect(validateImageDiscoveryInputs(root, registry)).toEqual(expect.arrayContaining([
      expect.stringContaining('Missing Catalog images snapshot'),
    ]));

    fs.writeFileSync(
      path.join(root, 'data/catalog/versions/v50/images.json'),
      `${JSON.stringify({
        schemaVersion: 2,
        data: {
          entities: {
            林若悠: {
              type: 'character',
              images: [{ url: 'https://example.com/lin.png', theme: 'default', tags: [] }],
            },
          },
        },
      })}\n`,
    );
    expect(validateImageDiscoveryInputs(root, registry)).toEqual([]);
  });

  it('requires every generated loader manifest to cover Registry exactly', () => {
    const root = createProject();
    writeManifests(root, ['v49']);
    expect(validateGeneratedCoverage(root, registry)).toEqual(expect.arrayContaining([
      expect.stringContaining('datasetIndexLoaders is missing: v50'),
      expect.stringContaining('datasetCharacterLoaders is missing: v50'),
      expect.stringContaining('datasetFortuneIndexLoaders is missing: v50'),
      expect.stringContaining('termSummaryLoaders is missing: v50'),
    ]));
  });

  it('rejects duplicated full version maps and version-number capability decisions', () => {
    const root = createProject();
    fs.mkdirSync(path.join(root, 'packages', 'fixture', 'src', 'feature'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'packages', 'fixture', 'src', 'feature', 'bad.ts'),
      [
        'export const duplicated = { v49: {}, v50: {} };',
        "export function supportsPortraitVariants(version: string) { return version >= 'v50'; }",
      ].join('\n'),
    );
    expect(validateProductionVersionFacts(root, ['v49', 'v50'])).toEqual([
      'packages/fixture/src/feature/bad.ts duplicates the complete Catalog version map',
      'packages/fixture/src/feature/bad.ts derives a capability from a concrete Catalog version',
    ]);
  });

  it('ignores derived source directories while retaining handwritten source checks', () => {
    const root = createProject();
    for (const pathname of [
      'apps/wiki/dist/server.js',
      'apps/wiki/src/generated/manifest.ts',
    ]) {
      const absolutePath = path.join(root, pathname);
      fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
      fs.writeFileSync(absolutePath, 'export const versions = { v49: {}, v50: {} };\n');
    }

    const handwrittenPath = path.join(root, 'apps/wiki/src/catalog/versions.ts');
    fs.mkdirSync(path.dirname(handwrittenPath), { recursive: true });
    fs.writeFileSync(
      handwrittenPath,
      'export const versions = { v49: {}, v50: {} };\n',
    );

    expect(validateProductionVersionFacts(root, ['v49', 'v50'])).toEqual([
      'apps/wiki/src/catalog/versions.ts duplicates the complete Catalog version map',
    ]);
  });

  it('rejects complete version maps declared as interfaces or type literals', () => {
    const root = createProject();
    fs.mkdirSync(path.join(root, 'packages', 'fixture', 'src', 'feature'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'packages', 'fixture', 'src', 'feature', 'interface-map.ts'),
      'export interface VersionMap { v49: string; v50: string; }\n',
    );
    fs.writeFileSync(
      path.join(root, 'packages', 'fixture', 'src', 'feature', 'type-map.ts'),
      'export type VersionMap = { v49: string; v50: string };\n',
    );

    expect(validateProductionVersionFacts(root, ['v49', 'v50'])).toEqual(expect.arrayContaining([
      'packages/fixture/src/feature/interface-map.ts duplicates the complete Catalog version map',
      'packages/fixture/src/feature/type-map.ts duplicates the complete Catalog version map',
    ]));
  });

  it('still rejects complete published maps while Registry has a staged version', () => {
    const root = createProject();
    fs.mkdirSync(path.join(root, 'packages', 'fixture', 'src', 'feature'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'packages', 'fixture', 'src', 'feature', 'object-map.ts'),
      'export const versions = { v49: {}, v50: {} };\n',
    );
    fs.writeFileSync(
      path.join(root, 'packages', 'fixture', 'src', 'feature', 'interface-map.ts'),
      'export interface VersionMap { v49: string; v50: string; }\n',
    );
    fs.writeFileSync(
      path.join(root, 'packages', 'fixture', 'src', 'feature', 'type-map.ts'),
      'export type VersionMap = { v49: string; v50: string };\n',
    );

    expect(validateProductionVersionFacts(
      root,
      ['v49', 'v50', 'v53'],
      ['v49', 'v50'],
    )).toEqual(expect.arrayContaining([
      'packages/fixture/src/feature/object-map.ts duplicates the complete Catalog version map',
      'packages/fixture/src/feature/interface-map.ts duplicates the complete Catalog version map',
      'packages/fixture/src/feature/type-map.ts duplicates the complete Catalog version map',
    ]));
  });
});
