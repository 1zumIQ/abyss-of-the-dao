import { WORKSHOP_UUID_V7_SOURCE } from './index';

/**
 * The grammar of a published release's object pathnames. Schema-free, so
 * browser code can recognize an image without Zod or SemVer; every pattern and
 * schema that reads these pathnames takes its grammar from here. A package
 * record is a lowercase UUIDv7, a release version a stable SemVer core without
 * leading zeros, and an image is named by its lowercase SHA-256.
 */
export const RELEASE_VERSION = '(?:0|[1-9][0-9]*)\\.(?:0|[1-9][0-9]*)\\.(?:0|[1-9][0-9]*)';
export const SHA256 = '[0-9a-f]{64}';
const PACKAGE_DIRECTORY = `packages/(?<packageRecordId>${WORKSHOP_UUID_V7_SOURCE})`;
export const RELEASE_DIRECTORY = `${PACKAGE_DIRECTORY}/releases/(?<version>${RELEASE_VERSION})`;

export function whole(source: string): RegExp {
  return new RegExp(`^${source}$`, 'u');
}

/** An image in the immutable V1 layout, keyed by its release. */
export const WORKSHOP_RELEASE_IMAGE_PATHNAME_PATTERN = whole(`${RELEASE_DIRECTORY}/assets/(?<sha256>${SHA256})\\.webp`);

/** An image in the V2 layout, shared by every release of its package. */
export const WORKSHOP_PACKAGE_IMAGE_PATHNAME_PATTERN = whole(`${PACKAGE_DIRECTORY}/assets/(?<sha256>${SHA256})\\.webp`);
