import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { catalogDataPackageRoot, monorepoRoot } from '@daoyuan/catalog-data/paths';
import { CARD_MANIFEST_CORE_VERSIONS, loadPublishedCardManifestSnapshot } from '@daoyuan/catalog-data/workshop-card-manifests';
import { renderStagedDefinitions, stagedDefinitions } from './testing/staged-definitions';

function copyWorkspace(root: string, name: 'catalog' | 'catalog-data'): void {
  const original = path.join(monorepoRoot, 'packages', name);
  const copied = path.join(root, 'packages', name);
  fs.mkdirSync(copied, { recursive: true });
  fs.copyFileSync(path.join(original, 'package.json'), path.join(copied, 'package.json'));
  fs.cpSync(path.join(original, 'src'), path.join(copied, 'src'), { recursive: true });
  const modules = path.join(copied, 'node_modules');
  fs.mkdirSync(path.join(modules, '@daoyuan'), { recursive: true });
  for (const dependency of fs.readdirSync(path.join(original, 'node_modules'))) {
    if (dependency === '@daoyuan') {
      for (const workspace of fs.readdirSync(path.join(original, 'node_modules', dependency))) {
        const target = workspace === 'catalog' || workspace === 'catalog-data'
          ? path.join(root, 'packages', workspace)
          : fs.realpathSync(path.join(original, 'node_modules', dependency, workspace));
        fs.symlinkSync(target, path.join(modules, dependency, workspace));
      }
    } else {
      fs.symlinkSync(fs.realpathSync(path.join(original, 'node_modules', dependency)), path.join(modules, dependency));
    }
  }
}

describe('new game version onboarding', () => {
  it('generates patch and staged-series support by changing only registration and raw inputs', async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-version-onboarding-')));
    try {
      copyWorkspace(root, 'catalog');
      copyWorkspace(root, 'catalog-data');
      const dataRoot = path.join(root, 'packages/catalog-data');
      fs.cpSync(path.join(catalogDataPackageRoot, 'data/cards'), path.join(dataRoot, 'data/cards'), { recursive: true });
      const definitionsPath = path.join(root, 'packages/catalog/src/versioning/definitions.ts');
      const definitionSource = fs.readFileSync(definitionsPath, 'utf8');
      const definitions = stagedDefinitions();
      definitions.catalog.push({ key: 'v55', label: '5.5', coreVersion: '5.5.0' });
      for (const [coreVersion, catalogVersion, sourceCore, opening] of [
        ['5.4.3', 'v54', '5.4.2', false],
        ['5.5.0', 'v55', '5.3.0', true],
      ] as const) {
        const formalName = `《道渊》v${coreVersion}`;
        definitions.cards.push({
          coreVersion, catalogVersion, formalName, aliases: [],
          manifest: { componentProfile: 'expanded', inheritsFrom: sourceCore },
          characterPools: true, opening,
        });
        const source = z.looseObject({ name: z.string(), data: z.looseObject({ name: z.string() }) }).parse(JSON.parse(fs.readFileSync(
          path.join(dataRoot, 'data/cards', sourceCore, 'source.json'), 'utf8',
        )));
        source.data.name = formalName;
        source.name = formalName;
        const target = path.join(dataRoot, 'data/cards', coreVersion, 'source.json');
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, JSON.stringify(source));
      }
      fs.writeFileSync(definitionsPath, renderStagedDefinitions(definitionSource, definitions));

      // A clean generation must bootstrap without loading any of its own output.
      for (const target of [
        'src/workshop/card-manifests/published-manifests',
        'src/workshop/card-manifests/published-loaders.ts',
        'src/workshop/card-manifests/character-pools.ts',
        'src/opening/builtin-data.json',
        'src/opening/card-identities.json',
      ]) fs.rmSync(path.join(dataRoot, target), { recursive: true, force: true });

      const run = (script: string, args: string[] = []) => execFileSync(
        process.execPath,
        [fileURLToPath(import.meta.resolve('tsx/cli')), path.join(dataRoot, script), ...args],
        { cwd: dataRoot, encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      const generator = 'src/versions/generate-version-data.ts';
      expect(run(generator)).toContain('generated');
      expect(run(generator, ['--check'])).toContain('current');

      const inspectScript = 'inspect-staged-versions.ts';
      fs.writeFileSync(path.join(dataRoot, inspectScript), `
import assert from 'node:assert/strict';
import { getCatalogVersionRegistration, PUBLISHED_VERSION_KEYS, DEFAULT_VERSION_KEY } from '@daoyuan/catalog/versioning';
import { loadPublishedCardManifestSnapshot, publishedCardCoreVersions } from '@daoyuan/catalog-data/workshop-card-manifests';
import { getWorkshopLegacyCharacterPools } from '@daoyuan/catalog-data/workshop-character-pools';
import { getOpeningBuiltinData, getOpeningCardIdentity } from '@daoyuan/catalog-data/opening';
for (const core of ['5.4.3', '5.5.0']) {
  const { manifest } = await loadPublishedCardManifestSnapshot(core);
  assert.equal(manifest.coreVersion, core);
  assert.equal(manifest.source.formalName, '《道渊》v' + core);
  assert.equal(getWorkshopLegacyCharacterPools(core)?.length, 8);
}
await assert.rejects(loadPublishedCardManifestSnapshot('5.4.4'));
assert.deepEqual(getOpeningBuiltinData('5.5.0'), getOpeningBuiltinData('5.3.0'));
assert.equal(getOpeningCardIdentity('《道渊》v5.5.0')?.coreVersion, '5.5.0');
assert.equal(PUBLISHED_VERSION_KEYS.includes('v55'), false);
assert.equal(DEFAULT_VERSION_KEY, 'v54');
const hashes = Object.fromEntries(await Promise.all(publishedCardCoreVersions.map(async core => [core, (await loadPublishedCardManifestSnapshot(core)).cardManifestHash])));
console.log(JSON.stringify({ hashes, wikiCore: getCatalogVersionRegistration('v54').coreVersion }));
`);
      const reportSchema = z.object({ hashes: z.record(z.string(), z.string()), wikiCore: z.string() });
      const report = reportSchema.parse(JSON.parse(run(inspectScript)));
      expect(report.wikiCore).toBe('5.4.2');
      for (const core of CARD_MANIFEST_CORE_VERSIONS) {
        expect(report.hashes[core]).toBe((await loadPublishedCardManifestSnapshot(core)).cardManifestHash);
      }

      // Advancing Wiki's explicit selection changes no consumer or loader code.
      definitions.catalog.find(({ key }) => key === 'v54')!.coreVersion = '5.4.3';
      fs.writeFileSync(definitionsPath, renderStagedDefinitions(definitionSource, definitions));
      expect(reportSchema.parse(JSON.parse(run(inspectScript))).wikiCore).toBe('5.4.3');

      fs.rmSync(path.join(dataRoot, 'src/workshop/card-manifests/published-manifests/5.4.3.ts'));
      expect(() => run(generator, ['--check'])).toThrow(/stale/u);
      expect(run(generator)).toContain('generated');
      expect(run(generator, ['--check'])).toContain('current');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);
});
