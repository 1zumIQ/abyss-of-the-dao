import { assetIdSchema, entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { draftStylePathSchemaV1 } from '@daoyuan/domain/mod-content/draft';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import {
  type ValidationLocatorV1,
} from './';

function encodePointerSegment(segment: string | number): string {
  return String(segment).replaceAll('~', '~0').replaceAll('/', '~1');
}

export function jsonPointerFromPath(path: readonly (string | number)[]): string {
  return path.length === 0 ? '' : `/${path.map(encodePointerSegment).join('/')}`;
}

export function locatorForSubmissionPath(
  issuePath: readonly PropertyKey[],
): ValidationLocatorV1 {
  const path = issuePath.map((segment) => (
    typeof segment === 'symbol' ? String(segment) : segment
  ));
  const [area, targetId, ...remaining] = path;

  if (area === 'entries' && typeof targetId === 'string' && entryIdSchema.safeParse(targetId).success) {
    return {
      area: 'entries',
      target: { kind: 'entry', entryId: targetId },
      pointer: jsonPointerFromPath(remaining),
    };
  }
  if (area === 'assets' && typeof targetId === 'string' && assetIdSchema.safeParse(targetId).success) {
    return {
      area: 'assets',
      target: { kind: 'asset', assetId: targetId },
      pointer: jsonPointerFromPath(remaining),
    };
  }
  if (
    (area === 'dependencies' || area === 'conflicts')
    && typeof targetId === 'string'
    && workshopNormalizedLabelSchema.safeParse(targetId).success
  ) {
    return {
      area: 'relations',
      target: {
        kind: 'relation',
        relation: area === 'dependencies' ? 'dependency' : 'conflict',
        targetId,
      },
      pointer: jsonPointerFromPath(remaining),
    };
  }
  if (
    area === 'styles'
    && typeof targetId === 'string'
    && draftStylePathSchemaV1.safeParse(targetId).success
  ) {
    return {
      area: 'styles',
      target: { kind: 'file', path: targetId },
    };
  }
  if (area === 'readme') {
    return {
      area: 'readme',
      target: { kind: 'file', path: 'README.md' },
    };
  }
  if (area === 'package' && targetId === 'version') {
    return {
      area: 'version',
      target: { kind: 'package' },
      pointer: '/version',
    };
  }

  const normalized = area === 'package'
    ? path.slice(1)
    : path;
  return {
    area: 'package',
    target: { kind: 'package' },
    pointer: jsonPointerFromPath(normalized as readonly (string | number)[]),
  };
}
