import { formatJsonPointer } from '@daoyuan/schema/json-pointer';
import { assetIdSchema, entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { draftStylePathSchemaV1 } from '@daoyuan/domain/mod-content/draft';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import {
  type ValidationLocatorV1,
} from './';

function issueSegments(path: readonly PropertyKey[]) {
  return path.map(segment => typeof segment === 'symbol' ? String(segment) : segment);
}

function itemLocator(path: readonly (string | number)[]): ValidationLocatorV1 | undefined {
  const [area, targetId, ...remaining] = path;

  if (area === 'entries' && typeof targetId === 'string' && entryIdSchema.safeParse(targetId).success) {
    return {
      area: 'entries',
      target: { kind: 'entry', entryId: targetId },
      pointer: formatJsonPointer(remaining),
    };
  }
  if (area === 'assets' && typeof targetId === 'string' && assetIdSchema.safeParse(targetId).success) {
    return {
      area: 'assets',
      target: { kind: 'asset', assetId: targetId },
      pointer: formatJsonPointer(remaining),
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
      pointer: formatJsonPointer(remaining),
    };
  }
  return undefined;
}

/** Manifest paths include the signed payload and locate its top-level version. */
export function locatorForManifestPath(issuePath: readonly PropertyKey[]): ValidationLocatorV1 {
  const path = issueSegments(issuePath[0] === 'payload' ? issuePath.slice(1) : issuePath);
  return itemLocator(path) ?? {
    area: path[0] === 'version' ? 'version' : 'package',
    target: { kind: 'package' },
    pointer: formatJsonPointer(path),
  };
}

export function locatorForSubmissionPath(issuePath: readonly PropertyKey[]): ValidationLocatorV1 {
  const path = issueSegments(issuePath);
  const item = itemLocator(path);
  if (item) return item;
  const [area, targetId] = path;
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
    pointer: formatJsonPointer(normalized),
  };
}
