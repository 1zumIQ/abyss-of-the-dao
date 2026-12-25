import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import semver from 'semver';
import * as z from 'zod';

import { catalogDataPackageRoot, monorepoRoot } from '@daoyuan/data/paths';
import { stagedDefinitions, unregisteredVersions } from '@daoyuan/data/testing/staged-definitions';
import { renderVersionDefinitionsSource } from '@daoyuan/data/version-registration';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';

import { startStageDriver, type StageDriver } from './testing/stage-driver';

// Generation reads registration through Content and Domain, so every workspace
// on that path is copied and linked to the other copies.
const COPIED_WORKSPACES = ['content', 'domain', 'rules', 'data', 'card-data'] as const;

function copyWorkspace(root: string, name: typeof COPIED_WORKSPACES[number]): void {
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
        const target = (COPIED_WORKSPACES as readonly string[]).includes(workspace)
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
  it('generates and publishes a new series by changing only registration and raw inputs', async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-version-onboarding-')));
    let driver: StageDriver | undefined;
    try {
      for (const workspace of COPIED_WORKSPACES) copyWorkspace(root, workspace);
      const dataRoot = path.join(root, 'packages/data');
      const cardDataRoot = path.join(root, 'packages/card-data');
      fs.cpSync(path.join(catalogDataPackageRoot, 'data/cards'), path.join(dataRoot, 'data/cards'), { recursive: true });
      const definitionsPath = path.join(root, 'packages/content/src/versioning/definitions.ts');
      const definitionSource = fs.readFileSync(definitionsPath, 'utf8');
      const definitions = stagedDefinitions();
      // Stage one step past the newest real card so real releases never collide.
      const { newest, patch, series } = unregisteredVersions(definitions);
      const selected = definitions.catalog.find(({ key }) => key === patch.series)!.coreVersion;
      const previousPolicy = structuredClone(definitions.catalogPolicy);
      const absent = semver.inc(patch.coreVersion, 'patch')!;
      definitions.catalog.push({ key: series.key, label: series.label, coreVersion: series.coreVersion });
      for (const [coreVersion, catalogVersion, sourceCore, opening] of [
        [patch.coreVersion, patch.series, newest.coreVersion, false],
        [series.coreVersion, series.key, '5.3.0', true],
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
      fs.writeFileSync(definitionsPath, renderVersionDefinitionsSource(definitionSource, definitions));

      // A clean generation must bootstrap without loading any of its own output.
      for (const target of [
        ...CARD_MANIFEST_CORE_VERSIONS.map((core) => `src/manifests/published-manifests/${core}.ts`),
        'src/manifests/published-loaders.ts',
        'src/manifests/character-pools.ts',
        'src/bundles/generated.ts',
        'src/opening/builtin-data.json',
      ]) fs.rmSync(path.join(cardDataRoot, target), { recursive: true, force: true });

      // Every stage loads in a fresh module graph, as a separate `tsx` process
      // would; one driver process hosts them all.
      const stages = startStageDriver(cardDataRoot);
      driver = stages;
      const stage = (name: string, source: string) => {
        fs.writeFileSync(path.join(cardDataRoot, name), source);
        return () => stages.run(path.join(cardDataRoot, name));
      };
      // Generation is the owner function `daoyuan version generate --apply`
      // calls; the check is the freshness gate `validate:version-artifacts` runs.
      const generate = stage('generate-staged-versions.ts', `
export { writeVersionArtifacts as default } from './src/versions/generate-version-data';
`);
      const check = stage('check-staged-versions.ts', `
export { assertVersionArtifactsCurrent as default } from './src/versions/generate-version-data';
`);
      await expect(generate()).resolves.toBeUndefined();
      await expect(check()).resolves.toBeUndefined();

      const literal = JSON.stringify;
      const inspect = stage('inspect-staged-versions.ts', `
import assert from 'node:assert/strict';
import { getCatalogVersionRegistration, PUBLISHED_VERSION_KEYS, DEFAULT_VERSION_KEY, TERM_INDEX_LATEST_VERSION_KEY } from '@daoyuan/content/versioning';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { getWorkshopLegacyCharacterPools } from '@daoyuan/card-data/character-pools';
import { getOpeningBuiltinData, getOpeningCardIdentity } from '@daoyuan/card-data/opening';
export default async function inspect() {
  for (const core of ${literal([patch.coreVersion, series.coreVersion])}) {
    // A newly registered core publishes the single core, without components.
    const { published, card } = await loadPublishedCardCoreSnapshot(core);
    assert.equal(published.schemaVersion, 2);
    assert.equal('components' in published.data, false);
    assert.equal(card.coreVersion, core);
    assert.equal(card.source.formalName, '《道渊》v' + core);
    assert.equal(getWorkshopLegacyCharacterPools(core)?.length, 8);
  }
  await assert.rejects(loadPublishedCardCoreSnapshot(${literal(absent)}));
  assert.deepEqual(getOpeningBuiltinData(${literal(series.coreVersion)}), getOpeningBuiltinData('5.3.0'));
  assert.equal(getOpeningCardIdentity(${literal(`《道渊》v${series.coreVersion}`)})?.coreVersion, ${literal(series.coreVersion)});
  const hashes = Object.fromEntries(await Promise.all(CARD_MANIFEST_CORE_VERSIONS.map(async core => [core, (await loadPublishedCardCoreSnapshot(core)).cardManifestHash])));
  return {
    hashes,
    wikiCore: getCatalogVersionRegistration(${literal(patch.series)}).coreVersion,
    published: PUBLISHED_VERSION_KEYS,
    default: DEFAULT_VERSION_KEY,
    termIndexLatest: TERM_INDEX_LATEST_VERSION_KEY,
  };
}
`);
      const reportSchema = z.object({
        hashes: z.record(z.string(), z.string()),
        wikiCore: z.string(),
        published: z.array(z.string()),
        default: z.string(),
        termIndexLatest: z.string(),
      });
      const report = reportSchema.parse(await inspect());
      expect(report).toMatchObject({ wikiCore: selected, ...previousPolicy });
      for (const core of CARD_MANIFEST_CORE_VERSIONS) {
        expect(report.hashes[core]).toBe((await loadPublishedCardCoreSnapshot(core)).cardManifestHash);
      }

      // Advance the existing series selection and publish the new series without editing consumers.
      definitions.catalog.find(({ key }) => key === patch.series)!.coreVersion = patch.coreVersion;
      definitions.catalogPolicy.published.push(series.key);
      definitions.catalogPolicy.default = series.key;
      definitions.catalogPolicy.termIndexLatest = series.key;
      fs.writeFileSync(definitionsPath, renderVersionDefinitionsSource(definitionSource, definitions));
      expect(reportSchema.parse(await inspect())).toMatchObject({
        wikiCore: patch.coreVersion,
        published: [...previousPolicy.published, series.key],
        default: series.key,
        termIndexLatest: series.key,
      });

      fs.rmSync(path.join(cardDataRoot, `src/manifests/published-manifests/${patch.coreVersion}.ts`));
      await expect(check()).rejects.toThrow(/stale/u);
      await expect(generate()).resolves.toBeUndefined();
      await expect(check()).resolves.toBeUndefined();
    } finally {
      await driver?.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);
});
