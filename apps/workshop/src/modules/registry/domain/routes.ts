import { z } from 'zod';

import {
  packageVersionSchema,
  publisherIdSchema,
} from '@/modules/content/domain';
import { packageIdSchemaV1 } from '@/modules/resolution/domain';

export const WORKSHOP_REGISTRY_API_ROOT = '/workshop/api/registry' as const;
export const WORKSHOP_REGISTRY_PAGE_ROOT = '/workshop' as const;

function encodeSegment(value: string): string {
  return encodeURIComponent(value);
}

/**
 * Next page params may retain a canonical percent-encoded dynamic segment in
 * production. Accept already-decoded values, or decode exactly one canonical
 * layer before handing the identity to its owning schema.
 */
export function decodeCanonicalWorkshopRouteSegment(
  value: string,
): string | null {
  if (!value.includes('%')) return value;
  try {
    const decoded = decodeURIComponent(value);
    return encodeSegment(decoded) === value ? decoded : null;
  } catch {
    return null;
  }
}

function packageId(value: string): string {
  return packageIdSchemaV1.parse(value);
}

function version(value: string): string {
  return packageVersionSchema.parse(value);
}

function publisherId(value: string): string {
  return publisherIdSchema.parse(value);
}

export function registryPackagesApiPath(): string {
  return `${WORKSHOP_REGISTRY_API_ROOT}/packages`;
}

export function registryPackageApiPath(rawPackageId: string): string {
  return `${registryPackagesApiPath()}/${encodeSegment(packageId(rawPackageId))}`;
}

export function registryReleaseHistoryApiPath(rawPackageId: string): string {
  return `${registryPackageApiPath(rawPackageId)}/releases`;
}

export function registryExactReleaseApiPath(
  rawPackageId: string,
  rawVersion: string,
): string {
  return `${registryReleaseHistoryApiPath(rawPackageId)}/${encodeSegment(version(rawVersion))}`;
}

export function registryArtifactDownloadApiPath(
  rawPackageId: string,
  rawVersion: string,
): string {
  return `${registryExactReleaseApiPath(rawPackageId, rawVersion)}/artifact`;
}

export function registryReleaseReadmeApiPath(
  rawPackageId: string,
  rawVersion: string,
): string {
  return `${registryExactReleaseApiPath(rawPackageId, rawVersion)}/readme`;
}

export function registryReleaseReadmeRawApiPath(
  rawPackageId: string,
  rawVersion: string,
): string {
  return `${registryReleaseReadmeApiPath(rawPackageId, rawVersion)}/raw`;
}

export function registryReleaseEntriesApiPath(
  rawPackageId: string,
  rawVersion: string,
): string {
  return `${registryExactReleaseApiPath(rawPackageId, rawVersion)}/entries`;
}

export function registryReleaseAssetsApiPath(
  rawPackageId: string,
  rawVersion: string,
): string {
  return `${registryExactReleaseApiPath(rawPackageId, rawVersion)}/assets`;
}

export function registryReleaseRelationsApiPath(
  rawPackageId: string,
  rawVersion: string,
): string {
  return `${registryExactReleaseApiPath(rawPackageId, rawVersion)}/relations`;
}

export function registryPublisherApiPath(rawPublisherId: string): string {
  return `${WORKSHOP_REGISTRY_API_ROOT}/publishers/${encodeSegment(publisherId(rawPublisherId))}`;
}

export function registryPublisherPackagesApiPath(rawPublisherId: string): string {
  return `${registryPublisherApiPath(rawPublisherId)}/packages`;
}

export function registryTargetsApiPath(): string {
  return `${WORKSHOP_REGISTRY_API_ROOT}/targets`;
}

export function workshopPackagePagePath(rawPackageId: string): string {
  return `${WORKSHOP_REGISTRY_PAGE_ROOT}/packages/${encodeSegment(packageId(rawPackageId))}`;
}

export function workshopExactReleasePagePath(
  rawPackageId: string,
  rawVersion: string,
): string {
  return `${workshopPackagePagePath(rawPackageId)}/releases/${encodeSegment(version(rawVersion))}`;
}

export function workshopPublisherPagePath(rawPublisherId: string): string {
  return `${WORKSHOP_REGISTRY_PAGE_ROOT}/publishers/${encodeSegment(publisherId(rawPublisherId))}`;
}

export const registryArtifactDownloadPathSchemaV1 = z.string()
  .min(1)
  .max(2_048)
  .superRefine((value, context) => {
    let parsed: URL;
    try {
      parsed = new URL(value, 'https://workshop.invalid');
    } catch {
      context.addIssue({ code: 'custom', message: 'Invalid Workshop artifact URL' });
      return;
    }

    const segments = parsed.pathname.split('/');
    if (
      parsed.origin !== 'https://workshop.invalid'
      || parsed.search !== ''
      || parsed.hash !== ''
      || segments.length !== 9
      || segments[1] !== 'workshop'
      || segments[2] !== 'api'
      || segments[3] !== 'registry'
      || segments[4] !== 'packages'
      || segments[6] !== 'releases'
      || segments[8] !== 'artifact'
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Expected the canonical Workshop artifact API route',
      });
      return;
    }

    try {
      const decodedPackageId = decodeURIComponent(segments[5]);
      const decodedVersion = decodeURIComponent(segments[7]);
      if (registryArtifactDownloadApiPath(decodedPackageId, decodedVersion) !== value) {
        context.addIssue({
          code: 'custom',
          message: 'Workshop artifact API route must use canonical segment encoding',
        });
      }
    } catch {
      context.addIssue({
        code: 'custom',
        message: 'Workshop artifact API route contains an invalid encoded segment',
      });
    }
  });

export const registryReleaseReadmeRawPathSchemaV1 = z.string()
  .min(1)
  .max(2_048)
  .superRefine((value, context) => {
    let parsed: URL;
    try {
      parsed = new URL(value, 'https://workshop.invalid');
    } catch {
      context.addIssue({ code: 'custom', message: 'Invalid Workshop README URL' });
      return;
    }

    const segments = parsed.pathname.split('/');
    if (
      parsed.origin !== 'https://workshop.invalid'
      || parsed.search !== ''
      || parsed.hash !== ''
      || segments.length !== 10
      || segments[1] !== 'workshop'
      || segments[2] !== 'api'
      || segments[3] !== 'registry'
      || segments[4] !== 'packages'
      || segments[6] !== 'releases'
      || segments[8] !== 'readme'
      || segments[9] !== 'raw'
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Expected the canonical Workshop raw README API route',
      });
      return;
    }

    try {
      const decodedPackageId = decodeURIComponent(segments[5]);
      const decodedVersion = decodeURIComponent(segments[7]);
      if (registryReleaseReadmeRawApiPath(decodedPackageId, decodedVersion) !== value) {
        context.addIssue({
          code: 'custom',
          message: 'Workshop README API route must use canonical segment encoding',
        });
      }
    } catch {
      context.addIssue({
        code: 'custom',
        message: 'Workshop README API route contains an invalid encoded segment',
      });
    }
  });
