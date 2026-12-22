
const MAX_PACKAGE_RESOURCE_PATH_LENGTH = 240;
// A relative reference can be longer than either canonical endpoint: it may contain one `../`
// for every one-character source directory and then the complete target path. Three times the
// canonical path limit safely covers that worst-case representation while retaining a hard bound.
const MAX_PACKAGE_RESOURCE_REFERENCE_LENGTH = MAX_PACKAGE_RESOURCE_PATH_LENGTH * 3;
const URL_SCHEME_PATTERN = /^[A-Za-z][A-Za-z\d+.-]*:/;

export function hasUrlScheme(destination: string): boolean {
  return URL_SCHEME_PATTERN.test(destination);
}

/** A destination outside the package: any URL scheme, or a protocol-relative URL. */
export function isExternalResourceReference(destination: string): boolean {
  return hasUrlScheme(destination) || destination.startsWith('//');
}

/** Package-root source identity for Markdown embedded outside a package file tree. */
export const WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH = 'PACKAGE.md';

type ResourcePathErrorCode =
  | 'EMPTY_REFERENCE'
  | 'INVALID_SOURCE_PATH'
  | 'INVALID_TARGET_PATH'
  | 'ABSOLUTE_REFERENCE'
  | 'EXTERNAL_REFERENCE'
  | 'BACKSLASH_NOT_ALLOWED'
  | 'EMPTY_PATH_SEGMENT'
  | 'QUERY_OR_FRAGMENT_NOT_ALLOWED'
  | 'REFERENCE_OUTSIDE_PACKAGE';

const RESOURCE_PATH_ERROR_MESSAGES = {
  EMPTY_REFERENCE: 'Resource reference must not be empty',
  INVALID_SOURCE_PATH: 'Resource source path must be a canonical package path',
  INVALID_TARGET_PATH: 'Resource target path must be a canonical package path',
  ABSOLUTE_REFERENCE: 'Resource reference must be relative to its package file',
  EXTERNAL_REFERENCE: 'Resource reference must not use an external URL',
  BACKSLASH_NOT_ALLOWED: 'Resource paths must use POSIX separators',
  EMPTY_PATH_SEGMENT: 'Resource paths must not contain empty segments',
  QUERY_OR_FRAGMENT_NOT_ALLOWED: 'Resource references must not include a query or fragment',
  REFERENCE_OUTSIDE_PACKAGE: 'Resource reference must not escape the package root',
} as const satisfies Record<ResourcePathErrorCode, string>;

export class ResourcePathError extends Error {
  constructor(readonly code: ResourcePathErrorCode, options?: ErrorOptions) {
    super(RESOURCE_PATH_ERROR_MESSAGES[code], options);
    this.name = 'ResourcePathError';
  }
}

function assertTextShape(value: string, code: 'INVALID_SOURCE_PATH' | 'INVALID_TARGET_PATH'): void {
  if (
    value.length === 0
    || value.length > MAX_PACKAGE_RESOURCE_PATH_LENGTH
    || value !== value.normalize('NFC')
    || value.includes('\0')
    || value.includes('\r')
    || value.includes('\n')
    || value.startsWith('/')
    || value.startsWith('./')
    || hasUrlScheme(value)
    || value.includes('?')
    || value.includes('#')
  ) {
    throw new ResourcePathError(code);
  }
  if (value.includes('\\')) {
    throw new ResourcePathError('BACKSLASH_NOT_ALLOWED');
  }
}

function parseCanonicalPackagePath(
  value: string,
  code: 'INVALID_SOURCE_PATH' | 'INVALID_TARGET_PATH',
): string[] {
  assertTextShape(value, code);
  const segments = value.split('/');
  if (segments.some((segment) => segment.length === 0)) {
    throw new ResourcePathError('EMPTY_PATH_SEGMENT');
  }
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    throw new ResourcePathError(code);
  }
  return segments;
}

function parseReference(reference: string): string[] {
  if (reference.length === 0) {
    throw new ResourcePathError('EMPTY_REFERENCE');
  }
  if (
    reference.length > MAX_PACKAGE_RESOURCE_REFERENCE_LENGTH
    || reference !== reference.normalize('NFC')
    || reference.includes('\0')
  ) {
    throw new ResourcePathError('INVALID_TARGET_PATH');
  }
  if (isExternalResourceReference(reference)) {
    throw new ResourcePathError('EXTERNAL_REFERENCE');
  }
  if (reference.startsWith('/')) {
    throw new ResourcePathError('ABSOLUTE_REFERENCE');
  }
  if (reference.includes('\\')) {
    throw new ResourcePathError('BACKSLASH_NOT_ALLOWED');
  }
  if (reference.includes('?') || reference.includes('#')) {
    throw new ResourcePathError('QUERY_OR_FRAGMENT_NOT_ALLOWED');
  }

  const segments = reference.split('/');
  if (segments.some((segment) => segment.length === 0)) {
    throw new ResourcePathError('EMPTY_PATH_SEGMENT');
  }
  return segments;
}

function normalizeRelativeSegments(base: readonly string[], reference: readonly string[]): string[] {
  const resolved = [...base];
  for (const segment of reference) {
    if (segment === '.') {
      continue;
    }
    if (segment === '..') {
      if (resolved.length === 0) {
        throw new ResourcePathError('REFERENCE_OUTSIDE_PACKAGE');
      }
      resolved.pop();
      continue;
    }
    resolved.push(segment);
  }
  if (resolved.length === 0) {
    throw new ResourcePathError('INVALID_TARGET_PATH');
  }
  return resolved;
}

export function resolvePackageResourceReference(
  sourcePath: string,
  reference: string,
): string {
  const sourceSegments = parseCanonicalPackagePath(sourcePath, 'INVALID_SOURCE_PATH');
  const referenceSegments = parseReference(reference);
  const resolved = normalizeRelativeSegments(sourceSegments.slice(0, -1), referenceSegments);
  const path = resolved.join('/');
  parseCanonicalPackagePath(path, 'INVALID_TARGET_PATH');
  return path;
}

export function tryResolvePackageResourceReference(
  sourcePath: string,
  reference: string,
): string | null {
  try {
    return resolvePackageResourceReference(sourcePath, reference);
  } catch (error) {
    if (error instanceof ResourcePathError) {
      return null;
    }
    throw error;
  }
}

export function formatPackageResourceReference(
  sourcePath: string,
  targetPath: string,
): string {
  const sourceSegments = parseCanonicalPackagePath(sourcePath, 'INVALID_SOURCE_PATH');
  const targetSegments = parseCanonicalPackagePath(targetPath, 'INVALID_TARGET_PATH');
  const sourceDirectory = sourceSegments.slice(0, -1);

  let sharedSegmentCount = 0;
  while (
    sharedSegmentCount < sourceDirectory.length
    && sharedSegmentCount < targetSegments.length
    && sourceDirectory[sharedSegmentCount] === targetSegments[sharedSegmentCount]
  ) {
    sharedSegmentCount += 1;
  }

  const upwardSegments = Array.from(
    { length: sourceDirectory.length - sharedSegmentCount },
    () => '..',
  );
  const relativeSegments = [
    ...upwardSegments,
    ...targetSegments.slice(sharedSegmentCount),
  ];
  const relativePath = relativeSegments.join('/');
  return relativePath.startsWith('../') ? relativePath : `./${relativePath}`;
}
