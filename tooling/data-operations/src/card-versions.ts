import { execFileSync } from 'node:child_process';
import path from 'node:path';

import * as Effect from 'effect/Effect';

import type { CardVersionsProvision, VersionCheck } from '@daoyuan/app-manifest/provisions';
import { planVersionArtifacts, writeVersionArtifacts } from '@daoyuan/card-data/version-artifacts';
import { checkCardCompatibility, reviewDigest } from '@daoyuan/card-data/version-compatibility';
import { failed } from '@daoyuan/cli/operation';
import { VERSION_DEFINITIONS } from '@daoyuan/content/versioning/cards';
import { extractDaoYuanCoreVersion } from '@daoyuan/content/versioning/core-version';
import { readReferencedCardSource } from '@daoyuan/data/card-file';
import { validateCatalogVersions } from '@daoyuan/data/catalog-version-validation';
import { assertVersionDefinitionsValid } from '@daoyuan/data/version-definitions';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/** Historical inputs and projections whose committed bytes must never change. */
const HISTORICAL_PATHS = [':(glob)packages/data/data/cards/*/source.json', 'packages/card-data/src/manifests/published-manifests'] as const;

function readSource(reference: Parameters<typeof readReferencedCardSource>[0], repositoryRoot: string) {
  try {
    return readReferencedCardSource(reference, repositoryRoot);
  } catch (error) {
    throw failed((error as Error).message, { cause: error });
  }
}

function attempt(name: string, passed: string, run: () => readonly string[]): VersionCheck {
  try {
    const problems = run();
    return problems.length === 0 ? { name, status: 'passed', detail: passed } : { name, status: 'failed', detail: `${problems.length} problem(s)`, items: problems };
  } catch (error) {
    return { name, status: 'failed', detail: (error as Error).message };
  }
}

const selectedCardChecks = Effect.fn('data-operations.selected-card-checks')(function* (coreVersion: string): Effect.fn.Return<VersionCheck[], unknown> {
  const card = VERSION_DEFINITIONS.cards.find((candidate) => candidate.coreVersion === coreVersion);
  if (!card) return [{ name: 'registration', status: 'failed', detail: `Card ${coreVersion} is not registered` }];
  const checks: VersionCheck[] = [];
  const series = VERSION_DEFINITIONS.catalog.find(({ key }) => key === card.catalogVersion);
  checks.push({
    name: 'series-selection',
    status: 'passed',
    detail: series?.coreVersion === coreVersion
      ? `${card.catalogVersion} selects ${coreVersion}`
      : `${card.catalogVersion} selects ${series?.coreVersion ?? 'nothing'}; ${coreVersion} is a registered exact card`,
  });
  if (!card.manifest) return checks;
  // Generated modules load lazily so a stale projection cannot break the other checks.
  const { loadVerifiedCardCoreSnapshot } = yield* portStep(() => import('@daoyuan/card-data/manifests'));
  checks.push(yield* portStep(() => loadVerifiedCardCoreSnapshot(coreVersion)).pipe(Effect.match({
    onSuccess: ({ card: manifest, cardManifestHash }): VersionCheck => (manifest.coreVersion === coreVersion && manifest.source.formalName === card.formalName
      ? { name: 'manifest', status: 'passed', detail: `Manifest ${coreVersion} loads as ${card.formalName} (${cardManifestHash})` }
      : { name: 'manifest', status: 'failed', detail: `Manifest ${coreVersion} does not identify ${card.formalName}` }),
    onFailure: (error): VersionCheck => ({ name: 'manifest', status: 'failed', detail: (error as Error).message }),
  })));
  if (card.characterPools) {
    const { getWorkshopLegacyCharacterPools, WORKSHOP_CHARACTER_POOL_SLOTS } = yield* portStep(() => import('@daoyuan/card-data/character-pools'));
    checks.push(getWorkshopLegacyCharacterPools(coreVersion)?.length === WORKSHOP_CHARACTER_POOL_SLOTS.length
      ? { name: 'character-pools', status: 'passed', detail: `${coreVersion} exposes ${WORKSHOP_CHARACTER_POOL_SLOTS.length} character pools` }
      : { name: 'character-pools', status: 'failed', detail: `${coreVersion} has no generated character pools` });
  }
  if (card.opening) {
    const { getOpeningBuiltinData, getOpeningCardIdentity } = yield* portStep(() => import('@daoyuan/card-data/opening'));
    const identity = getOpeningCardIdentity(card.formalName);
    const data = identity?.coreVersion === coreVersion ? attempt('opening', '', () => {
      getOpeningBuiltinData(coreVersion);
      return [];
    }) : null;
    checks.push(data?.status === 'passed'
      ? { name: 'opening', status: 'passed', detail: `${card.formalName} is recognized with its opening data` }
      : { name: 'opening', status: 'failed', detail: `${card.formalName} is not recognized as opening ${coreVersion}` });
  }
  return checks;
});

/** A provision method whose body runs synchronously: its throw rejects the Promise the provision declares. */
function settled<A>(body: () => A): Promise<A> {
  return runPromise(Effect.try({ try: body, catch: (error) => error }));
}

/** Reviewed CardManifest, character-pool and opening generation and checks. */
export const cardVersions = {
  checkCompatibility: ({ from, to }, context) => settled(() => {
    const fromSource = readSource({ coreVersion: from }, context.repositoryRoot);
    const toSource = readSource(to, context.repositoryRoot);
    const detected = extractDaoYuanCoreVersion(toSource.formalName ?? '');
    const target = to.coreVersion ?? (detected.success ? detected.coreVersion : undefined);
    if (target === undefined) throw failed('The supplied card name does not identify an exact DaoYuan version');
    const checks = checkCardCompatibility({ from, fromSource: fromSource.source, to: target, toSource: toSource.source });
    return { from, to: target, checks, reviewDigest: reviewDigest(checks) };
  }),

  planArtifacts: (context) => runPromise(portStep(() => planVersionArtifacts()).pipe(
    Effect.map((artifacts) => artifacts.map((artifact) => ({ ...artifact, path: path.relative(context.repositoryRoot, artifact.path) }))),
  )),

  writeArtifacts: () => writeVersionArtifacts(),

  validate: ({ coreVersion }, context) => runPromise(Effect.gen(function* () {
    const checks: VersionCheck[] = [
      attempt('registration', 'VERSION_DEFINITIONS is valid', () => {
        assertVersionDefinitionsValid();
        return [];
      }),
      attempt('catalog-versions', 'Catalog registration, policy and generated coverage are consistent', () => validateCatalogVersions()),
    ];
    checks.push(yield* portStep(() => planVersionArtifacts()).pipe(Effect.match({
      onSuccess: (artifacts): VersionCheck => {
        const stale = artifacts.filter(({ state }) => state !== 'current');
        return stale.length === 0
          ? { name: 'generated-artifacts', status: 'passed', detail: 'Manifests, loaders, pools and opening projections are current' }
          : {
              name: 'generated-artifacts',
              status: 'failed',
              detail: 'Generated version artifacts are stale; run daoyuan version generate --apply',
              items: stale.map(({ label, state }) => `${label}: ${state}`),
            };
      },
      onFailure: (error): VersionCheck => ({ name: 'generated-artifacts', status: 'failed', detail: (error as Error).message }),
    })));
    checks.push(attempt('historical-stability', 'Committed exact sources and Manifest modules are unchanged', () => execFileSync(
      'git',
      ['-C', context.repositoryRoot, 'diff', '--name-only', 'HEAD', '--', ...HISTORICAL_PATHS],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).split('\n').filter(Boolean)));
    if (coreVersion) checks.push(...yield* selectedCardChecks(coreVersion));
    return checks;
  })),
} satisfies CardVersionsProvision;
