import { describe, expect, it } from 'vitest';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import * as z from 'zod';
import { WorkshopDymodVerificationError } from './errors';
import { decodeRegistryIndex, releaseKey, selectRegistryMemberships } from './support';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

type ZodIssueLeaf = z.core.$ZodIssue & { path: PropertyKey[] };

function flattenZodIssues(issues: readonly z.core.$ZodIssue[], base: readonly PropertyKey[] = []): ZodIssueLeaf[] {
  return issues.flatMap((issue) => {
    const path = [...base, ...issue.path];
    if (issue.code === 'invalid_union' && issue.errors.some((branch) => branch.length > 0)) {
      return issue.errors.flatMap((branch) => flattenZodIssues(branch, path));
    }
    return [{ ...issue, path }];
  });
}

/** Leaf schema issues behind the Registry snapshot verification failure `run` throws. */
function registryIssuesThrownBy(run: () => unknown): ZodIssueLeaf[] {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(WorkshopDymodVerificationError);
    expect(error).toMatchObject({ stage: 'registry-snapshot' });
    const { cause } = error as WorkshopDymodVerificationError;
    if (cause instanceof z.ZodError) return flattenZodIssues(cause.issues);
    throw error;
  }
  throw new Error('Expected a Registry snapshot verification failure');
}

const zodIssue = (path: readonly PropertyKey[], code: z.core.$ZodIssue['code'], fields: Record<string, unknown> = {}) =>
  expect.objectContaining({ path, code, ...fields });

const bytes = (value: unknown) => new TextEncoder().encode(canonicalizeJson(value));
const base = { cardManifests: [], packages: [] };
const openingDirectory = { pathname: `workshop-static/registry/v1/opening-directories/${'a'.repeat(64)}.json`, sha256: 'a'.repeat(64), byteLength: 128 };

describe('Scripts Registry Index transport versions', () => {
  it('retains V1 without a directory', () => {
    expect(decodeRegistryIndex(bytes({ ...base, schemaVersion: 1 })).schemaVersion).toBe(1);
  });
  it.each([2, 3, 4, 5])('retains the V%s directory losslessly', schemaVersion => {
    const input = { ...base, schemaVersion, openingDirectory };
    expect(decodeRegistryIndex(bytes(input))).toEqual(input);
    expect(registryIssuesThrownBy(() => decodeRegistryIndex(bytes({ ...base, schemaVersion }))))
      .toContainEqual(zodIssue(['openingDirectory'], 'invalid_type'));
  });
  it('rejects an added V1 directory and unknown future versions', () => {
    expect(registryIssuesThrownBy(() => decodeRegistryIndex(bytes({ ...base, schemaVersion: 1, openingDirectory }))))
      .toContainEqual(zodIssue([], 'unrecognized_keys', { keys: ['openingDirectory'] }));
    expect(registryIssuesThrownBy(() => decodeRegistryIndex(bytes({ ...base, schemaVersion: 99, openingDirectory }))))
      .toContainEqual(zodIssue(['schemaVersion'], 'invalid_value'));
  });
  it('selects a release from a history and card list longer than the Index once allowed', () => {
    const release = (version: string) => ({
      version, counts: { scriptEntries: 0 },
      artifact: { sha256: 'b'.repeat(64), byteLength: 512 },
      releaseDocument: { sha256: 'c'.repeat(64), byteLength: 256 },
    });
    const wire = decodeRegistryIndex(bytes({
      schemaVersion: 7, openingDirectory,
      cardManifests: Array.from({ length: 65 }, () => ({})),
      packages: [{
        packageId: 'dlc:long_history',
        releases: Array.from({ length: 10_001 }, (_, index) => release(`${10_001 - index}.0.0`)),
      }],
    }));
    const selected = releaseKey({ packageId: 'dlc:long_history', version: '1.0.0' });

    expect([...selectRegistryMemberships(wire, new Set([selected])).memberships.keys()]).toEqual([selected]);
  });
  it('rejects duplicate versions in withdrawn history even when no artifact is requested', () => {
    const wire = decodeRegistryIndex(bytes({
      schemaVersion: 6, cardManifests: [], openingDirectory,
      packages: [{
        packageId: 'dlc:withdrawn', availability: 'withdrawn',
        releases: [{ version: '1.0.0' }, { version: '1.0.0' }],
      }],
    }));
    expect(() => selectRegistryMemberships(wire, new Set())).toThrow(WorkshopDymodVerificationError);
  });
  it('accepts withdrawn built-in DLC history for Preview registry reads', () => {
    const wire = decodeRegistryIndex(bytes({
      schemaVersion: 6, cardManifests: [], openingDirectory,
      packages: [{
        packageId: 'dlc:daoyuan.workshop_character_pool',
        availability: 'withdrawn',
        releases: [{ version: '5.2.0' }],
      }],
    }));

    expect(selectRegistryMemberships(wire, new Set()).memberships.size).toBe(0);

    const available = decodeRegistryIndex(bytes({
      schemaVersion: 5, cardManifests: [], openingDirectory,
      packages: [{
        packageId: 'dlc:daoyuan.workshop_character_pool',
        releases: [{
          version: '5.2.0',
          artifact: { sha256: 'b'.repeat(64), byteLength: 512 },
          releaseDocument: { sha256: 'c'.repeat(64), byteLength: 256 },
          counts: { scriptEntries: 1 },
        }],
      }],
    }));
    expect(() => selectRegistryMemberships(available, new Set())).toThrow(WorkshopDymodVerificationError);
  });
  it.each([4, 5])('binds V%s compact releases while excluding yanked and withdrawn history', (schemaVersion) => {
    const release = {
      version: '1.0.0',
      artifact: { sha256: 'b'.repeat(64), byteLength: 512 },
      releaseDocument: { sha256: 'c'.repeat(64), byteLength: 256 },
      ...(schemaVersion === 5 ? { counts: { scriptEntries: 1 } } : {}),
    };
    const input = {
      schemaVersion, cardManifests: [], openingDirectory,
      packages: [{
        packageId: 'dlc:compact',
        releases: [release, { ...release, version: '0.9.0', availability: 'yanked' }],
      }, {
        packageId: 'dlc:withdrawn', availability: 'withdrawn',
        releases: [{ version: '1.0.0', artifact: { sha256: 'd'.repeat(64) } }],
      }],
    };
    const wire = decodeRegistryIndex(bytes(input));
    expect(wire).toEqual(input);
    const selected = new Set(input.packages.flatMap((pkg) => pkg.releases.map(
      ({ version }) => releaseKey({ packageId: pkg.packageId, version }),
    )));
    const { memberships } = selectRegistryMemberships(wire, selected);
    expect(memberships.size).toBe(1);
    expect(memberships.get(releaseKey({ packageId: 'dlc:compact', version: release.version }))).toEqual({
      release: {
        packageId: 'dlc:compact', version: release.version,
        artifact: { ...release.artifact, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
        releaseDocumentSha256: release.releaseDocument.sha256,
      },
      releaseDocumentByteLength: release.releaseDocument.byteLength,
    });
    expect(selectRegistryMemberships(wire, new Set()).memberships.size).toBe(0);
    // V3 releases carry no compact form: every package states its availability.
    expect(registryIssuesThrownBy(() => decodeRegistryIndex(bytes({ ...input, schemaVersion: 3 }))))
      .toContainEqual(zodIssue(['packages', 0, 'availability'], 'invalid_value'));
  });
});
