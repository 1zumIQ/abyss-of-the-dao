import { z } from 'zod';

import {
  packageIdSchemaV1,
  packageVersionSchema,
  publisherIdSchema,
} from '@/modules/content/domain/manifest';
import { workshopDymodEntryIdSchemaV1 } from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';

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

function registryPackagesApiPath(): string {
  return `${WORKSHOP_REGISTRY_API_ROOT}/packages`;
}

function registryPackageApiPath(rawPackageId: string): string {
  return `${registryPackagesApiPath()}/${encodeSegment(packageId(rawPackageId))}`;
}

export function registryReleaseHistoryApiPath(rawPackageId: string): string {
  return `${registryPackageApiPath(rawPackageId)}/releases`;
}

function registryExactReleaseApiPath(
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

function registryReleaseReadmeApiPath(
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

export function workshopModalEntryEmbedPath(
  rawPackageId: string,
  rawVersion: string,
  rawEntryId: string,
): string {
  const canonicalPackageId = packageId(rawPackageId);
  const canonicalVersion = version(rawVersion);
  const entryId = workshopDymodEntryIdSchemaV1.parse(rawEntryId);
  return `${WORKSHOP_REGISTRY_PAGE_ROOT}/embed/packages/${encodeSegment(canonicalPackageId)}/releases/${encodeSegment(canonicalVersion)}/entries/${encodeSegment(entryId)}`;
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
