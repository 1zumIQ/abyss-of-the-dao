import { z } from 'zod';

const packageTypeSchema = z.enum(['dlc', 'mod']);
const markerSchema = z.strictObject({
  title: z.string().min(1).max(256).refine(
    (value) => !value.includes('[') && !value.includes(']'),
  ),
  packageType: packageTypeSchema,
  packageId: z.string().min(1).max(256),
  version: z.string().min(1).max(256),
  artifactSha256Prefix: z.string().regex(/^[0-9a-f]{16}$/u),
  entryId: z.string().min(1).max(256),
}).superRefine((marker, context) => {
  if (!marker.packageId.startsWith(`${marker.packageType}:`)) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Marker namespace does not match package ID',
    });
  }
});

export type WorkshopManagedEntryMarker = z.infer<typeof markerSchema>;

function splitSegments(value: string): readonly string[] | null {
  if (!value.startsWith('[') || !value.endsWith(']')) return null;
  const segments: string[] = [];
  let cursor = 0;
  while (cursor < value.length) {
    if (value[cursor] !== '[') return null;
    const end = value.indexOf(']', cursor + 1);
    if (end <= cursor + 1) return null;
    segments.push(value.slice(cursor + 1, end));
    cursor = end + 1;
  }
  return segments.length === 5 ? segments : null;
}

export function parseWorkshopManagedEntryMarker(
  value: unknown,
): WorkshopManagedEntryMarker | null {
  if (typeof value !== 'string') return null;
  const segments = splitSegments(value);
  if (!segments) return null;
  const [namespace, title, version, artifactClaim, entryId] = segments;
  const separator = artifactClaim.indexOf('#');
  if (
    separator <= 0
    || separator !== artifactClaim.lastIndexOf('#')
    || separator === artifactClaim.length - 1
  ) {
    return null;
  }
  const parsed = markerSchema.safeParse({
    title,
    packageType: namespace.toLowerCase(),
    version,
    packageId: artifactClaim.slice(0, separator),
    artifactSha256Prefix: artifactClaim.slice(separator + 1),
    entryId,
  });
  return parsed.success ? parsed.data : null;
}

export function formatWorkshopManagedEntryMarker(
  marker: WorkshopManagedEntryMarker,
): string {
  const value = markerSchema.parse(marker);
  return `[${value.packageType.toUpperCase()}][${value.title}][${value.version}]`
    + `[${value.packageId}#${value.artifactSha256Prefix}]`
    + `[${value.entryId}]`;
}
