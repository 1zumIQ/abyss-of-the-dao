import { registeredCardHash } from '@daoyuan/content/workshop-identity';
import fc from 'fast-check';
import semver from 'semver';
import { describe, expect, it } from 'vitest';

import {
  resolverRequestDataSchema,
  trustedCatalogSnapshotDataSchemaV2,
} from './contracts';
import {
  explainParsedPrePublicationCandidate,
  prePublicationPackageCandidateSchemaV1,
  resolveParsedPrePublicationCandidate,
} from './pre-publication-candidate';
import { prepareWorkshopCatalog } from './solver';

const CORE = 'daoyuan.core';
const PACKAGES = ['dlc:daoyuan.alpha', 'dlc:daoyuan.beta', 'dlc:daoyuan.gamma'] as const;
const VERSIONS = ['1.0.0', '1.2.3', '2.0.0'] as const;
const RANGES = ['*', '^1.0.0', '^2.0.0', '~1.2.0', '>=1.1.0'] as const;
const HASH = 'a'.repeat(64);

type Release = Readonly<{
  version: string;
  dependencies: Readonly<Record<string, string>>;
  conflicts: Readonly<Record<string, string>>;
}>;
type Catalog = ReadonlyMap<string, readonly Release[]>;

const relationArb = (owner: string) => fc.dictionary(
  fc.constantFrom(...PACKAGES.filter((id) => id !== owner)),
  fc.constantFrom(...RANGES),
  { maxKeys: 2 },
);
const catalogArb: fc.Arbitrary<Catalog> = fc.tuple(...PACKAGES.map((id) => fc.uniqueArray(
  fc.record({
    version: fc.constantFrom(...VERSIONS),
    dependencies: relationArb(id),
    conflicts: fc.oneof({ weight: 3, arbitrary: fc.constant({}) }, { weight: 1, arbitrary: relationArb(id) }),
  }),
  { selector: ({ version }) => version, maxLength: 3 },
))).map((releases) => new Map(PACKAGES.map((id, index) => [id, releases[index]!])));
const rootsArb = fc.subarray([...PACKAGES], { minLength: 1 });

/** Every package of `selection` has its dependencies, meets no conflict, and none depends on itself through others. */
function isValidSelection(selection: ReadonlyMap<string, Release>): boolean {
  for (const [, release] of selection) {
    for (const [id, range] of Object.entries(release.dependencies)) {
      const dependency = selection.get(id);
      if (!dependency || !semver.satisfies(dependency.version, range)) return false;
    }
    for (const [id, range] of Object.entries(release.conflicts)) {
      const other = selection.get(id);
      if (other && semver.satisfies(other.version, range)) return false;
    }
  }
  const visiting = new Set<string>();
  const done = new Set<string>();
  const acyclicFrom = (id: string): boolean => {
    if (done.has(id)) return true;
    if (visiting.has(id)) return false;
    visiting.add(id);
    const ok = Object.keys(selection.get(id)!.dependencies).every(acyclicFrom);
    done.add(id);
    return ok;
  };
  return [...selection.keys()].every(acyclicFrom);
}

/** Brute force over every assignment of at most one release per package. */
function isSatisfiable(catalog: Catalog, roots: readonly string[]): boolean {
  const choices = PACKAGES.map((id) => [null, ...catalog.get(id)!] as const);
  const search = (index: number, selection: Map<string, Release>): boolean => {
    if (index === PACKAGES.length) {
      return roots.every((id) => selection.has(id)) && isValidSelection(selection);
    }
    return choices[index]!.some((release) => {
      const next = new Map(selection);
      if (release !== null) next.set(PACKAGES[index]!, release);
      return search(index + 1, next);
    });
  };
  return search(0, new Map());
}

// A card component no current card lists; a conflict with it makes a release ineligible.
const HISTORICAL_COMPONENT = 'daoyuan.unknown.immortal';

function snapshotOf(
  catalog: Catalog,
  yanked: ReadonlySet<string> = new Set(),
  ineligible: ReadonlySet<string> = new Set(),
) {
  return trustedCatalogSnapshotDataSchemaV2.parse({
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash: registeredCardHash('5.2.0')!,
      components: [{ id: CORE, required: true, dependencies: {}, conflicts: {}, entries: [] }],
    }],
    packages: [...catalog].filter(([, releases]) => releases.length > 0).map(([id, releases]) => ({
      id,
      type: 'dlc',
      availability: 'available',
      releases: releases.map((release) => ({
        version: release.version,
        availability: yanked.has(`${id}@${release.version}`) ? 'yanked' : 'available',
        dependencies: { [CORE]: '^5.2.0', ...release.dependencies },
        conflicts: ineligible.has(`${id}@${release.version}`)
          ? { ...release.conflicts, [HISTORICAL_COMPONENT]: '<5.0.0' }
          : release.conflicts,
        artifactSha256: HASH,
        blobIds: [],
        contentVersion: 1,
        entries: [{ entryId: 'entry_018f0000-0000-7000-8000-000000000001', kind: 'worldbook', defaultEnabled: true }],
      })),
    })),
  });
}

function resolve(catalog: Catalog, roots: readonly string[], yanked?: ReadonlySet<string>, ineligible?: ReadonlySet<string>) {
  return prepareWorkshopCatalog(snapshotOf(catalog, yanked, ineligible)).resolve(
    resolverRequestDataSchema.parse({
      coreVersion: '5.2.0',
      packages: roots.map((id) => ({ id, selection: { kind: 'solve' } })),
      candidateSelections: [],
      excludedPackageIds: [],
    }),
  ).response;
}

describe('Workshop configuration solver', () => {
  it('resolves exactly the requests some acyclic, conflict-free selection satisfies, and returns such a selection', () => {
    fc.assert(
      fc.property(catalogArb, rootsArb, (catalog, roots) => {
        const result = resolve(catalog, roots);
        expect(result.status).toBe(isSatisfiable(catalog, roots) ? 'resolved' : 'failed');
        if (result.status !== 'resolved') return;

        const selection = new Map(result.packages.map(({ id, version }) => [
          id,
          catalog.get(id)!.find((release) => release.version === version)!,
        ]));
        expect(roots.every((id) => selection.has(id))).toBe(true);
        expect(isValidSelection(selection)).toBe(true);
      }),
      { numRuns: 300, seed: 20261242 },
    );
  });
});

describe('explanation of a candidate', () => {
  it('accepts exactly the cores the full resolver accepts, and otherwise names a constraint', () => {
    fc.assert(
      fc.property(catalogArb, fc.dictionary(fc.constantFrom(...PACKAGES), fc.constantFrom(...RANGES), { minKeys: 1 }), (catalog, dependencies) => {
        const snapshot = snapshotOf(catalog);
        const candidate = prePublicationPackageCandidateSchemaV1.parse({
          id: 'dlc:daoyuan.candidate', type: 'dlc', version: '1.0.0', dependencies, conflicts: {}, entries: [],
        });
        const { attempts, findings } = explainParsedPrePublicationCandidate(candidate, snapshot);

        expect(attempts).toEqual(resolveParsedPrePublicationCandidate(candidate, snapshot).attempts
          .filter(({ status }) => status === 'resolved'));
        expect(findings.length > 0).toBe(attempts.length === 0);
      }),
      { numRuns: 300, seed: 20261231 },
    );
  });
});

describe('Workshop configuration solver with yanked releases', () => {
  it('solves as if yanked releases did not exist, and never selects one for a solved request', () => {
    fc.assert(
      fc.property(
        catalogArb,
        rootsArb,
        fc.subarray(PACKAGES.flatMap((id) => VERSIONS.map((version) => `${id}@${version}`))),
        (catalog, roots, yankedList) => {
          const yanked = new Set(yankedList);
          const available: Catalog = new Map([...catalog].map(([id, releases]) => [
            id,
            releases.filter(({ version }) => !yanked.has(`${id}@${version}`)),
          ]));
          const result = resolve(catalog, roots, yanked);
          expect(result.status).toBe(isSatisfiable(available, roots) ? 'resolved' : 'failed');
          if (result.status !== 'resolved') return;
          for (const { id, version } of result.packages) expect(yanked.has(`${id}@${version}`)).toBe(false);
        },
      ),
      { numRuns: 300, seed: 20261229 },
    );
  });
});

describe('Workshop configuration solver with ineligible historical releases', () => {
  it('solves as if releases that conflict with a card component did not exist, and never selects one', () => {
    fc.assert(
      fc.property(
        catalogArb,
        rootsArb,
        fc.subarray(PACKAGES.flatMap((id) => VERSIONS.map((version) => `${id}@${version}`))),
        (catalog, roots, ineligibleList) => {
          const ineligible = new Set(ineligibleList);
          const eligible: Catalog = new Map([...catalog].map(([id, releases]) => [
            id,
            releases.filter(({ version }) => !ineligible.has(`${id}@${version}`)),
          ]));
          const result = resolve(catalog, roots, new Set(), ineligible);
          expect(result.status).toBe(isSatisfiable(eligible, roots) ? 'resolved' : 'failed');
          if (result.status !== 'resolved') return;
          for (const { id, version } of result.packages) expect(ineligible.has(`${id}@${version}`)).toBe(false);
        },
      ),
      { numRuns: 300, seed: 20261215 },
    );
  });
});
