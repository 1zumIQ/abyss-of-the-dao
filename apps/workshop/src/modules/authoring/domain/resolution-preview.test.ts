import { describe, expect, it } from '@jest/globals';

import { workshopDraftResolutionPreviewSchemaV1 } from './resolution-preview';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const packageId = `mod:pub_v1_${'a'.repeat(32)}.snow`;

function preview() {
  return {
    draftId,
    revision: 7,
    version: { status: 'valid', value: '1.0.0' },
    resolvable: true,
    compatibleCoreVersions: ['5.2.0'],
    attempts: [{
      coreVersion: '5.2.0',
      status: 'resolved',
      loadOrder: [
        { kind: 'component', id: 'daoyuan.core' },
        { kind: 'package', id: packageId },
      ],
      dependencyDeclarations: [{
        declaredById: packageId,
        targetId: 'daoyuan.core',
        range: '^5.2.0',
      }],
      dependencyPath: [{
        declaredById: packageId,
        targetId: 'daoyuan.core',
        range: '^5.2.0',
      }],
    }],
  };
}

describe('Workshop Draft resolution preview read model', () => {
  it('strips same-version additions at the browser transport root', () => {
    const value = preview();

    expect(workshopDraftResolutionPreviewSchemaV1.parse({
      ...value,
      sameVersionAddition: true,
    })).toEqual(value);
  });

  it('accepts only a complete server-selected graph projection', () => {
    expect(workshopDraftResolutionPreviewSchemaV1.parse(preview())).toEqual(preview());
  });

  it('keeps an invalid author version separate from a resolvable dependency graph', () => {
    const value = preview();

    expect(workshopDraftResolutionPreviewSchemaV1.parse({
      ...value,
      version: {
        status: 'invalid',
        value: '',
        code: 'VERSION_REQUIRED',
        message: 'A release version is required',
      },
    })).toMatchObject({
      version: { status: 'invalid', code: 'VERSION_REQUIRED' },
      resolvable: true,
      compatibleCoreVersions: ['5.2.0'],
    });
  });

  it('rejects version diagnostics that contradict the author input', () => {
    const value = preview();

    expect(workshopDraftResolutionPreviewSchemaV1.safeParse({
      ...value,
      version: {
        status: 'invalid',
        value: '',
        code: 'VERSION_INVALID',
        message: 'Expected a canonical release SemVer',
      },
    }).success).toBe(false);
    expect(workshopDraftResolutionPreviewSchemaV1.safeParse({
      ...value,
      version: {
        status: 'invalid',
        value: '1.0.0',
        code: 'VERSION_INVALID',
        message: 'Expected a canonical release SemVer',
      },
    }).success).toBe(false);
  });

  it('rejects hidden artifact fields and paths outside the active graph', () => {
    const value = preview();
    expect(workshopDraftResolutionPreviewSchemaV1.safeParse({
      ...value,
      attempts: [{ ...value.attempts[0], artifactSha256: 'a'.repeat(64) }],
    }).success).toBe(false);
    expect(workshopDraftResolutionPreviewSchemaV1.safeParse({
      ...value,
      attempts: [{
        ...value.attempts[0],
        dependencyPath: [{
          declaredById: packageId,
          targetId: 'dlc:daoyuan.missing',
          range: '^1.0.0',
        }],
      }],
    }).success).toBe(false);
  });

  it('rejects dependency edges that contradict selected load order', () => {
    const value = preview();
    expect(workshopDraftResolutionPreviewSchemaV1.safeParse({
      ...value,
      attempts: [{
        ...value.attempts[0],
        loadOrder: [...value.attempts[0].loadOrder].reverse(),
      }],
    }).success).toBe(false);
  });
});
