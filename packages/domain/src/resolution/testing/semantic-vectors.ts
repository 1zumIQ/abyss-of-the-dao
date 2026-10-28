import {
  resolverRequestDataSchemaV1,
  trustedCatalogSnapshotDataSchemaV2,
  type ResolverRequestDataV1,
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
 */
export type SolverSemanticVector = Readonly<{
  name: string;
  request: ResolverRequestDataV1;
  catalog: TrustedCatalogSnapshotDataV2;
  satisfiable: boolean;
}>;

const CORE = 'daoyuan.core';
const OPTIONAL = 'daoyuan.optional';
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
    roots?: ResolverRequestDataV1['packages'];
    excludedPackageIds?: string[];
    retainedComponentIds?: string[];
    replaceableComponentPreferences?: ResolverRequestDataV1['replaceableComponentPreferences'];
    components?: TrustedCardManifestV1['components'];
  }> = {},
): SolverSemanticVector {
  return {
    name,
    satisfiable: options.satisfiable ?? true,
    request: resolverRequestDataSchemaV1.parse({
      coreVersion: '5.2.0',
      retainedComponentIds: options.retainedComponentIds ?? [],
      replaceableComponentPreferences: options.replaceableComponentPreferences ?? [],
      packages: options.roots ?? [{ id: A, selection: { kind: 'solve' } }],
      candidateSelections: [],
      excludedPackageIds: options.excludedPackageIds ?? [],
    }),
    catalog: trustedCatalogSnapshotDataSchemaV2.parse({
      cardManifests: [{
        coreVersion: '5.2.0',
        cardManifestHash: `sha256:${HASH}`,
        components: [{
          id: CORE, required: true, dependencies: {}, conflicts: {}, entries: [],
        }, ...(options.components ?? [])],
      }],
      packages,
    }),
  };
}

const optionalComponent: TrustedCardManifestV1['components'][number] = {
  id: OPTIONAL, required: false, dependencies: { [CORE]: '^5.2.0' }, conflicts: {}, entries: [],
};
const pin = (version: string): ResolverRequestDataV1['packages'] => [{
  id: A, selection: { kind: 'pin', version, artifactSha256: HASH },
}];
const { legacy, workshop } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds;
const implementationComponents: TrustedCardManifestV1['components'] = [legacy, workshop].map(id => ({
  id, required: false, dependencies: { [CORE]: '^5.2.0' },
  conflicts: { [id === legacy ? workshop : legacy]: '^5.2.0' }, entries: [],
}));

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
  vector('an optional component can enter through a package dependency', [
    pkg(A, release('1.0.0', { [OPTIONAL]: '^5.2.0' })),
  ], { components: [optionalComponent] }),
  vector('an explicitly retained component is a hard root', [], {
    roots: [], components: [optionalComponent], retainedComponentIds: [OPTIONAL],
  }),
  vector('a retained component conflict cannot be discarded', [
    pkg(A, release('1.0.0', { [CORE]: '^5.2.0' }, { [OPTIONAL]: '*' })),
  ], { components: [optionalComponent], retainedComponentIds: [OPTIONAL], satisfiable: false }),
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
  vector('a replaceable component preference yields to a compatible implementation', [
    pkg(A, release('1.0.0', { [CORE]: '^5.2.0' }, { [legacy]: '^5.2.0' })),
  ], {
    components: implementationComponents,
    replaceableComponentPreferences: [{ preferredComponentId: legacy, candidateComponentIds: [legacy, workshop] }],
  }),
];
