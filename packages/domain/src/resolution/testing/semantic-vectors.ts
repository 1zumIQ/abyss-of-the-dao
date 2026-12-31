import { registeredCardHash } from '@daoyuan/content/workshop-identity';
import {
  resolverRequestDataSchema,
  trustedCatalogSnapshotDataSchemaV2,
  type ResolverRequest,
  type TrustedCardManifestV1,
  type TrustedCatalogSnapshotDataV2,
  type TrustedPackageReleaseV2,
  type TrustedPackageV2,
} from '../contracts';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';

/**
 * Shared satisfiability facts for the server solver and the Previewer adapter.
 * Every release is runtime-bearing. Historical retain-exact admission and
 * Previewer's soft installed-version preferences are different scenarios, so
 * these vectors use solve/pin roots and compare validity rather than preference.
 *
 * The card is one core. `frozenComponents` adds the components a catalog
 * frozen before the single core still lists beside it: both implementations
 * must read past them, because only the core and packages are nodes.
 */
export type SolverSemanticVector = Readonly<{
  name: string;
  request: ResolverRequest;
  catalog: TrustedCatalogSnapshotDataV2;
  satisfiable: boolean;
}>;

const CORE = 'daoyuan.core';
const REALM = 'daoyuan.realm.xuantian';
const MVU = 'daoyuan.worldbook.core.mvu';
const { workshop: INJECTION } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds;
const POOL_DLC = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId;
const A = 'dlc:daoyuan.alpha';
const B = 'dlc:daoyuan.beta';
const C = 'dlc:daoyuan.gamma';
const HASH = 'a'.repeat(64);

function release(
  version: string,
  dependencies: Record<string, string> = { [CORE]: '^5.2.0' },
  conflicts: Record<string, string> = {},
  availability: TrustedPackageReleaseV2['availability'] = 'available',
): TrustedPackageReleaseV2 {
  return {
    version, availability, dependencies, conflicts,
    artifactSha256: HASH,
    blobIds: [],
    contentVersion: 1,
    entries: [{ entryId: 'entry_018f0000-0000-7000-8000-000000000001', kind: 'worldbook', defaultEnabled: true }],
  };
}

function pkg(id: string, ...releases: TrustedPackageReleaseV2[]): TrustedPackageV2 {
  return { id, type: 'dlc', availability: 'available', releases };
}

function vector(
  name: string,
  packages: TrustedPackageV2[],
  options: Readonly<{
    satisfiable?: boolean;
    roots?: ResolverRequest['packages'];
    excludedPackageIds?: string[];
    frozenComponents?: TrustedCardManifestV1['components'];
  }> = {},
): SolverSemanticVector {
  return {
    name,
    satisfiable: options.satisfiable ?? true,
    request: resolverRequestDataSchema.parse({
      coreVersion: '5.2.0',
      packages: options.roots ?? [{ id: A, selection: { kind: 'solve' } }],
      candidateSelections: [],
      excludedPackageIds: options.excludedPackageIds ?? [],
    }),
    catalog: trustedCatalogSnapshotDataSchemaV2.parse({
      cardManifests: [{
        coreVersion: '5.2.0',
        cardManifestHash: registeredCardHash('5.2.0')!,
        components: [{
          id: CORE, required: true, dependencies: {}, conflicts: {}, entries: [],
        }, ...(options.frozenComponents ?? [])],
      }],
      packages,
    }),
  };
}

/** Longer than the 256 releases an Index once allowed per package. */
const longHistory = Array.from({ length: 300 }, (_, index) => release(`1.${300 - index}.0`));

const pin = (version: string): ResolverRequest['packages'] => [{
  id: A, selection: { kind: 'pin', version, artifactSha256: HASH },
}];

export const solverSemanticVectors: readonly SolverSemanticVector[] = [
  vector('the core alone is a valid configuration', [], { roots: [] }),
  vector('dependencies are selected transitively', [
    pkg(A, release('1.0.0', { [B]: '^1.0.0' })),
    pkg(B, release('1.0.0', { [C]: '~1.2.0' })),
    pkg(C, release('1.2.3')),
  ]),
  vector('incompatible newest candidates backtrack to a valid version', [
    pkg(A, release('2.0.0', { [B]: '^2.0.0' }), release('1.0.0', { [B]: '^1.0.0' })),
    pkg(B, release('1.0.0')),
  ]),
  vector('a dependency range admits every release of a long history', [
    pkg(A, release('1.0.0', { [B]: '^1.0.0' })), pkg(B, ...longHistory),
  ]),
  vector('a long history without a matching release is unsatisfiable', [
    pkg(A, release('1.0.0', { [B]: '^1.0.0' })), pkg(B, ...longHistory), pkg(C, release('1.0.0', { [B]: '^2.0.0' })),
  ], { satisfiable: false, roots: [A, C].map(id => ({ id, selection: { kind: 'solve' } })) }),
  vector('two roots cannot require incompatible dependency ranges', [
    pkg(A, release('1.0.0', { [C]: '^1.0.0' })),
    pkg(B, release('1.0.0', { [C]: '^2.0.0' })),
    pkg(C, release('2.0.0'), release('1.0.0')),
  ], { satisfiable: false, roots: [A, B].map(id => ({ id, selection: { kind: 'solve' } })) }),
  vector('a missing dependency is unsatisfiable', [
    pkg(A, release('1.0.0', { [B]: '*' })),
  ], { satisfiable: false }),
  vector('a missing root is unsatisfiable', [], { satisfiable: false }),
  vector('an exact pin selects an available older release', [
    pkg(A, release('2.0.0'), release('1.0.0')),
  ], { roots: pin('1.0.0') }),
  vector('an absent pinned release is unsatisfiable', [
    pkg(A, release('2.0.0')),
  ], { roots: pin('1.0.0'), satisfiable: false }),
  vector('an incompatible pin cannot fall back to another version', [
    pkg(A, release('2.0.0', { [CORE]: '^6.0.0' }), release('1.0.0')),
  ], { roots: pin('2.0.0'), satisfiable: false }),
  vector('a required dependency cannot be explicitly excluded', [
    pkg(A, release('1.0.0', { [B]: '*' })), pkg(B, release('1.0.0')),
  ], { excludedPackageIds: [B], satisfiable: false }),
  vector('a yanked newest release is not a solve candidate', [
    pkg(A, release('2.0.0', { [CORE]: '^5.2.0' }, {}, 'yanked'), release('1.0.0')),
  ]),
  vector('only yanked candidates cannot satisfy a new root', [
    pkg(A, release('1.0.0', { [CORE]: '^5.2.0' }, {}, 'yanked')),
  ], { satisfiable: false }),
  vector('conflicting roots are unsatisfiable', [
    pkg(A, release('1.0.0', { [CORE]: '^5.2.0' }, { [B]: '*' })), pkg(B, release('1.0.0')),
  ], { roots: [A, B].map(id => ({ id, selection: { kind: 'solve' } })), satisfiable: false }),
  vector('a version-qualified conflict permits another dependency release', [
    pkg(A, release('1.0.0', { [B]: '*', [C]: '*' })),
    pkg(B, release('2.0.0'), release('1.0.0')),
    pkg(C, release('1.0.0', { [CORE]: '^5.2.0' }, { [B]: '^2.0.0' })),
  ]),
  vector('a conflict does not install an otherwise unused package', [
    pkg(A, release('1.0.0', { [CORE]: '^5.2.0' }, { [B]: '*' })), pkg(B, release('1.0.0')),
  ]),
  vector('components of a catalog frozen before the single core are not nodes', [
    pkg(A, release('1.0.0')),
  ], {
    frozenComponents: [{
      id: REALM, required: false, dependencies: { [B]: '*' }, conflicts: { [A]: '*' }, entries: [],
    }],
  }),
  vector('a historical component dependency requires the core to satisfy its range', [
    pkg(A, release('1.0.0', { [REALM]: '^5.2.0' })),
  ]),
  vector('every historical component constraint must hold on the core', [
    pkg(A, release('1.0.0', { [REALM]: '^5.2.0', [MVU]: '>=5.6.0' })),
  ], { satisfiable: false }),
  vector('an explicit core dependency is kept beside a historical one', [
    pkg(A, release('1.0.0', { [CORE]: '^6.0.0', [REALM]: '^5.2.0' })),
  ], { satisfiable: false }),
  vector('a historical injection dependency requires the character-pool DLC', [
    pkg(A, release('1.0.0', { [INJECTION]: '^5.2.0' })),
  ]),
  vector('a mismatched exact injection requirement fails', [
    pkg(A, release('1.0.0', { [INJECTION]: '5.6.0' })),
  ], { satisfiable: false }),
  vector('an excluded built-in cannot satisfy a transitive injection dependency', [
    pkg(A, release('1.0.0', { [B]: '*' })),
    pkg(B, release('1.0.0', { [INJECTION]: '^5.2.0' })),
  ], { excludedPackageIds: [POOL_DLC], satisfiable: false }),
  vector('a release that conflicts with a card component is not a solve candidate', [
    pkg(A, release('2.0.0', { [CORE]: '^5.2.0' }, { [REALM]: '<5.4.0' }), release('1.0.0')),
  ]),
  vector('a pinned release that conflicts with a card component fails', [
    pkg(A, release('2.0.0', { [CORE]: '^5.2.0' }, { [REALM]: '<5.4.0' }), release('1.0.0')),
  ], { roots: pin('2.0.0'), satisfiable: false }),
  vector('a nonmatching core-owned component conflict permits installation', [
    pkg(A, release('1.0.0', { [CORE]: '^5.2.0' }, { [REALM]: '<5.0.0' })),
  ]),
  vector('a core conflict in range is unsatisfiable', [
    pkg(A, release('1.0.0', { [B]: '*' })),
    pkg(B, release('1.0.0', { [C]: '*' }, { [CORE]: '^5.2.0' })),
    pkg(C, release('1.0.0')),
  ], { satisfiable: false }),
  vector('a core conflict out of range keeps its release eligible', [
    pkg(A, release('1.0.0', { [B]: '*' })),
    pkg(B, release('1.0.0', { [C]: '*' }, { [CORE]: '<5.0.0' })),
    pkg(C, release('1.0.0')),
  ]),
  vector('a required core version outside the declared range is unsatisfiable', [
    pkg(A, release('1.0.0', { [CORE]: '^6.0.0' })),
  ], { satisfiable: false }),
  vector('a dependency cycle has no valid load order', [
    pkg(A, release('1.0.0', { [CORE]: '^5.2.0', [B]: '*' })),
    pkg(B, release('1.0.0', { [CORE]: '^5.2.0', [A]: '*' })),
  ], { satisfiable: false }),
  vector('a cyclic newest release does not hide an acyclic older solution', [
    pkg(A, release('2.0.0', { [CORE]: '^5.2.0', [B]: '*' }), release('1.0.0')),
    pkg(B, release('1.0.0', { [CORE]: '^5.2.0', [A]: '^2.0.0' })),
  ]),
  vector('breaking a dependency cycle may require changing a dependency rather than the pinned root', [
    pkg(A, release('2.0.0', { [CORE]: '^5.2.0', [B]: '*' })),
    pkg(B, release('2.0.0', { [CORE]: '^5.2.0', [A]: '^2.0.0' }), release('1.0.0')),
  ], { roots: pin('2.0.0') }),
];
