import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@jest/globals';
import {
  validateCatalogVersions,
  validateGeneratedCoverage,
  validateProductionVersionFacts,
  validateRegistryAndPolicy,
  type CatalogVersionPolicyInput,
  type CatalogVersionRegistryEntry,
} from './validate-catalog-versions';

const roots: string[] = [];
const registry: CatalogVersionRegistryEntry[] = [
  { key: 'v49', label: '4.9', sourceFile: 'source.json', capabilities: { portraitVariants: false } },
  { key: 'v50', label: '5.0', sourceFile: 'source.json', capabilities: { portraitVariants: false } },
];
const policy: CatalogVersionPolicyInput = {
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
  for (const { key, sourceFile } of registry) {
    const versionRoot = path.join(root, 'data', 'catalog', 'versions', key);
    fs.mkdirSync(versionRoot, { recursive: true });
    fs.writeFileSync(path.join(versionRoot, sourceFile), '{}\n');
    fs.writeFileSync(path.join(versionRoot, 'term-summaries.json'), '{}\n');
    fs.mkdirSync(path.join(root, 'generated', 'catalog', key), { recursive: true });
  }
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
      { ...registry[0]!, key: 'v50', label: '5.0', sourceFile: '../v50/source.json' },
    ];
    const errors = validateRegistryAndPolicy(root, invalid, policy);
    expect(errors).toEqual(expect.arrayContaining([
      expect.stringContaining('Registry key is duplicated'),
      expect.stringContaining('Registry label is duplicated'),
      expect.stringContaining('Registry source path is duplicated'),
      expect.stringContaining('ordered old-to-new'),
    ]));
  });

  it('rejects invalid keys and source files outside their version directory', () => {
    const root = createProject();
    fs.writeFileSync(path.join(root, 'data', 'catalog', 'outside.json'), '{}\n');
    const errors = validateRegistryAndPolicy(root, [
      { ...registry[0]!, sourceFile: '../../outside.json' },
      { ...registry[1]!, key: '../v50' },
    ], policy);

    expect(errors).toEqual(expect.arrayContaining([
      expect.stringContaining('source file escapes its version directory'),
      expect.stringContaining('Registry key is invalid: ../v50'),
    ]));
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

  it('requires source, term summaries, and a complete capability declaration', () => {
    const root = createProject();
    fs.rmSync(path.join(root, 'data/catalog/versions/v49/source.json'));
    fs.rmSync(path.join(root, 'data/catalog/versions/v50/term-summaries.json'));
    const incomplete = registry.map((entry) => (
      entry.key === 'v50' ? { ...entry, capabilities: {} } : entry
    ));
    expect(validateRegistryAndPolicy(root, incomplete, policy)).toEqual(expect.arrayContaining([
      expect.stringContaining('Missing Catalog source'),
      expect.stringContaining('Missing Catalog term summaries'),
      expect.stringContaining('capabilities are incomplete for v50'),
    ]));
  });

  it('requires every generated loader manifest to cover Registry exactly', () => {
    const root = createProject();
    writeManifests(root, ['v49']);
    expect(validateGeneratedCoverage(root, registry)).toEqual(expect.arrayContaining([
      expect.stringContaining('datasetIndexLoaders is missing: v50'),
      expect.stringContaining('datasetCharacterLoaders is missing: v50'),
      expect.stringContaining('datasetFortuneIndexLoaders is missing: v50'),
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
