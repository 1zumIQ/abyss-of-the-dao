import { z } from 'zod';
import { workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';

import {
  entryIdSchema,
  packageTitleSchema,
  packageIdSchemaV1,
} from '@daoyuan/domain/mod-content/primitives';
import { packageTypeSchemaV1, packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';

const packageReleaseMarkerNamespaceSchema = z.enum(['DLC', 'MOD']);

const packageReleaseArtifactHashPrefixSchema = z.string()
  .regex(/^[0-9a-f]{16}$/u);

const packageReleaseMarkerTitleSchema = packageTitleSchema.refine(
  (title) => !title.includes('[') && !title.includes(']'),
  'PackageRelease marker title must not contain brackets',
);

const packageReleaseMarkerIdentitySchema = z.strictObject({
  packageType: packageTypeSchemaV1,
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  artifactSha256Prefix: packageReleaseArtifactHashPrefixSchema,
}).superRefine((identity, context) => {
  if (workshopPackageTypeOf(identity.packageId) !== identity.packageType) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Package type must match the package ID namespace',
    });
  }
});

export const packageReleaseMarkerSchema = z.strictObject({
  title: packageReleaseMarkerTitleSchema,
  identity: packageReleaseMarkerIdentitySchema,
  entryId: entryIdSchema,
});

export type PackageReleaseMarkerIdentity = z.infer<
  typeof packageReleaseMarkerIdentitySchema
>;
export type PackageReleaseMarker = z.infer<typeof packageReleaseMarkerSchema>;

const decodedPackageReleaseMarkerSchema = z.strictObject({
  namespace: packageReleaseMarkerNamespaceSchema,
  title: packageReleaseMarkerTitleSchema,
  version: packageVersionSchema,
  packageId: packageIdSchemaV1,
  artifactSha256Prefix: packageReleaseArtifactHashPrefixSchema,
  entryId: entryIdSchema,
}).superRefine((marker, context) => {
  if (workshopPackageTypeOf(marker.packageId) !== marker.namespace.toLowerCase()) {
    context.addIssue({
      code: 'custom',
      path: ['namespace'],
      message: 'Marker namespace must match the package ID namespace',
    });
  }
});

type MarkerSegments = readonly [string, string, string, string, string];

function hasExactlyFiveSegments(
  segments: string[],
): segments is [string, string, string, string, string] {
  return segments.length === 5;
}

function splitMarkerSegments(value: string): MarkerSegments | null {
  if (!value.startsWith('[') || !value.endsWith(']')) return null;

  const segments: string[] = [];
  let cursor = 0;

  while (cursor < value.length) {
    if (value[cursor] !== '[') return null;

    const closingBracket = value.indexOf(']', cursor + 1);
    if (closingBracket < 0 || closingBracket === cursor + 1) return null;

    segments.push(value.slice(cursor + 1, closingBracket));
    cursor = closingBracket + 1;
  }

  return hasExactlyFiveSegments(segments) ? segments : null;
}

function splitArtifactClaim(value: string): Readonly<{
  packageId: string;
  artifactSha256Prefix: string;
}> | null {
  const separator = value.indexOf('#');
  if (
    separator <= 0
    || separator !== value.lastIndexOf('#')
    || separator === value.length - 1
  ) {
    return null;
  }

  return {
    packageId: value.slice(0, separator),
    artifactSha256Prefix: value.slice(separator + 1),
  };
}

function addInvalidStructureIssue(context: z.RefinementCtx): typeof z.NEVER {
  context.addIssue({
    code: 'custom',
    message: 'Expected exactly five contiguous PackageRelease marker segments',
  });
  return z.NEVER;
}

const packageReleaseMarkerTextSchema = z.string().transform(
  (value, context): PackageReleaseMarker | typeof z.NEVER => {
    const segments = splitMarkerSegments(value);
    if (segments === null) return addInvalidStructureIssue(context);

    const [namespace, title, version, artifactClaim, entryId] = segments;
    const artifact = splitArtifactClaim(artifactClaim);
    if (artifact === null) return addInvalidStructureIssue(context);

    const decoded = decodedPackageReleaseMarkerSchema.safeParse({
      namespace,
      title,
      version,
      packageId: artifact.packageId,
      artifactSha256Prefix: artifact.artifactSha256Prefix,
      entryId,
    });

    if (!decoded.success) {
      for (const issue of decoded.error.issues) {
        context.addIssue({
          code: 'custom',
          path: issue.path,
          message: issue.message,
        });
      }
      return z.NEVER;
    }

    return {
      title: decoded.data.title,
      identity: {
        packageType: packageTypeSchemaV1.parse(
          decoded.data.namespace.toLowerCase(),
        ),
        packageId: decoded.data.packageId,
        version: decoded.data.version,
        artifactSha256Prefix: decoded.data.artifactSha256Prefix,
      },
      entryId: decoded.data.entryId,
    };
  },
);

export function parsePackageReleaseMarker(value: unknown): PackageReleaseMarker {
  return packageReleaseMarkerTextSchema.parse(value);
}

export function safeParsePackageReleaseMarker(value: unknown) {
  return packageReleaseMarkerTextSchema.safeParse(value);
}

export function formatPackageReleaseMarker(value: PackageReleaseMarker): string {
  const marker = packageReleaseMarkerSchema.parse(value);
  const namespace = marker.identity.packageType.toUpperCase();

  return `[${namespace}][${marker.title}][${marker.identity.version}]`
    + `[${marker.identity.packageId}#${marker.identity.artifactSha256Prefix}]`
    + `[${marker.entryId}]`;
}
