import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  encodeRegistryIndexWire,
  RegistryIndexSchemaVersion,
  verifyRegistryIndexCanonicalBytes,
  type RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import {
  solverSemanticVectors,
  type SolverSemanticVector,
} from '@daoyuan/domain/resolution/testing/semantic-vectors';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { initSync, solve_json as solveJson, solver_profile_json as solverProfileJson } from '@daoyuan/previewer/resolver-wasm';
import { localPreviewSolverProfile } from '@daoyuan/previewer/resolver-profile';

import { localPreviewResolutionRequestSchemaV1 } from '@daoyuan/previewer/domain/proposal';
import { createLocalPreviewResolverV1 } from './adapter';
import { createJsonLocalPreviewSolverKernelV1 } from './kernel';

let wasmMemory: WebAssembly.Memory;

beforeAll(() => {
  wasmMemory = initSync({ module: readFileSync(fileURLToPath(new URL(
    '../../../generated/resolver/workshop_resolver_bg.wasm', import.meta.url,
  ))) }).memory;
});

/** Only presentation/locator fields are invented; every solver fact comes from the shared vector. */
async function registryIndex(vector: SolverSemanticVector) {
  const index: RegistryIndex = {
    schemaVersion: RegistryIndexSchemaVersion,
    openingDirectory: {
      pathname: `workshop-static/registry/v1/opening-directories/${'f'.repeat(64)}.json`,
      sha256: 'f'.repeat(64), byteLength: 1,
    },
    cardManifests: vector.catalog.cardManifests.map(manifest => ({
      coreVersion: manifest.coreVersion,
      source: {
        catalogVersion: 'v52', formalName: 'Solver semantic fixture', aliases: [],
        contentHash: manifest.cardManifestHash,
      },
      components: manifest.components.map(component => ({
        id: component.id, displayName: component.id, description: '',
        required: component.required, memberEntryIds: [],
        dependencies: component.dependencies, conflicts: component.conflicts,
      })),
      entries: [],
    })),
    packages: vector.catalog.packages.map((pkg, packageIndex) => {
      if (pkg.availability !== 'available' || pkg.type !== 'dlc') {
        throw new Error('Shared solver vectors must use available DLC package records');
      }
      return {
        packageId: pkg.id, type: 'dlc', availability: 'available', publisher: null,
        releases: pkg.releases.map(release => ({
          version: release.version, availability: release.availability,
          displayName: pkg.id, summary: 'Solver semantic fixture', tags: [], publishedAt: '2026-10-25T00:00:00.000Z',
          contentVersion: release.contentVersion,
          counts: {
            dependencies: Object.keys(release.dependencies).length,
            conflicts: Object.keys(release.conflicts).length,
            worldbookEntries: release.entries.filter(entry => entry.kind === 'worldbook').length,
            characterEntries: release.entries.filter(entry => entry.kind === 'character').length,
            regexEntries: release.entries.filter(entry => entry.kind === 'regex').length,
            scriptEntries: release.entries.filter(entry => entry.kind === 'script').length,
            styles: 0, assets: 0, openingPresets: 0,
          },
          dependencies: release.dependencies, conflicts: release.conflicts,
          artifact: { sha256: release.artifactSha256, byteLength: 1, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
          releaseDocument: {
            pathname: `packages/018f0000-0000-7000-8000-${String(packageIndex + 1).padStart(12, '0')}/releases/${release.version}/release-document.json`,
            sha256: 'e'.repeat(64), byteLength: 1, mediaType: 'application/json',
          },
          thumbnail: null,
        })),
      };
    }),
  };
  return verifyRegistryIndexCanonicalBytes(new TextEncoder().encode(requireCanonicalJson(encodeRegistryIndexWire(index))));
}

function previewRequest({ request, catalog }: SolverSemanticVector) {
  const manifest = catalog.cardManifests.find(value => value.coreVersion === request.coreVersion)!;
  return localPreviewResolutionRequestSchemaV1.parse({
    schemaVersion: 1, actionId: 'semantic-consistency', sessionRevision: 1, operation: 'reconcile',
    coreVersion: request.coreVersion,
    availableComponents: manifest.components.map(component => ({
      componentId: component.id, version: manifest.coreVersion,
    })),
    rootComponents: [
      ...manifest.components.filter(component => component.required).map(component => component.id),
      ...request.retainedComponentIds,
    ],
    preferredComponents: [], excludedComponents: [],
    implementationPreferences: request.replaceableComponentPreferences.map(preference => ({
      ...preference, version: request.coreVersion,
    })),
    packages: request.packages.map(pkg => {
      if (pkg.selection.kind === 'retain-exact') {
        throw new Error('Historical retain-exact admission is not a Previewer solve preference');
      }
      return {
        packageId: pkg.id, provenance: 'user', installedPreference: null, proposedVersion: null,
        hardPin: pkg.selection.kind === 'pin' ? pkg.selection.version : null,
      };
    }),
    hardExclusions: request.excludedPackageIds,
  });
}

describe('shared resolver semantics: Previewer adapter and real WASM', () => {
  it('uses the shipped WASM resource profile for its wire decoder', () => {
    expect(JSON.parse(solverProfileJson())).toEqual(localPreviewSolverProfile);
  });

  it.each(solverSemanticVectors)('$name', async vector => {
    const preview = await createLocalPreviewResolverV1({
      registryIndex: await registryIndex(vector),
      kernel: createJsonLocalPreviewSolverKernelV1({
        solveJson, memoryByteLength: () => wasmMemory.buffer.byteLength,
      }),
    }).resolve(previewRequest(vector));

    // Incomplete/cancelled/rejected execution must never satisfy an unsatisfiable vector.
    expect(preview.status).toBe(vector.satisfiable ? 'resolved' : 'unsatisfiable');
  });
});
