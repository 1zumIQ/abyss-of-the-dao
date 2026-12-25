import { failed } from '@daoyuan/cli/operation';
import type { OperatorClient } from '@daoyuan/cli/operator';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, workshopEntityEntryKindSchemaAt } from '@daoyuan/domain/entry-content';
import { packageTypeSchemaV1 } from '@daoyuan/domain/mod-content/manifest';
import * as z from 'zod';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { envelope } from './client';

// Mirrors the owning Registry contracts while retaining only the fields this CLI uses.
// Readers accept shipped response versions because a target can run an older release.
const availability = z.enum(['available', 'yanked']);
const releaseSummary = z.looseObject({ version: z.string(), displayName: z.string(), summary: z.string(), publishedAt: z.string() });
const packageItem = z.looseObject({ packageId: z.string(), type: packageTypeSchemaV1, latestRelease: releaseSummary });
const listResponse = envelope([1], z.object({ items: z.array(packageItem), nextCursor: z.string().nullable() }));
const dashboardResponse = envelope([1], z.looseObject({
  packages: z.array(z.looseObject({
    packageRecordId: z.uuidv7(), packageId: z.string(), packageType: packageTypeSchemaV1,
    displayName: z.string(), stage: z.string(), version: z.string().nullable(),
    actions: z.array(z.looseObject({ kind: z.string() })),
  })),
  pagination: z.object({ totalCount: z.number().int().nonnegative() }),
}));
const release = releaseSummary.extend({
  packageId: z.string(), type: packageTypeSchemaV1, availability,
  contentCounts: z.record(z.string(), z.number().int().nonnegative()),
  relationCounts: z.object({ dependencies: z.number(), conflicts: z.number() }),
});
const packageResponse = envelope([3, 4], z.looseObject({ packageId: z.string(), latestRelease: release.nullable() }));
const releaseResponse = envelope([3, 4], release);
const identity = { packageId: z.string(), version: z.string() };
const relatedPackage = { targetId: z.string(), range: z.string() };
const relationsResponse = envelope([1, 2], z.looseObject({
  ...identity,
  availability,
  dependencies: z.array(z.looseObject({ ...relatedPackage, interpretedTargetId: z.string().nullable().optional() })),
  conflicts: z.array(z.looseObject({ ...relatedPackage, interpretedTargetId: z.null().optional() })),
  ineligibleComponentIds: z.array(z.string()).optional(),
  truncated: z.boolean(),
  completeArtifactUrl: z.string().nullable().optional(),
})).transform(({ data, ...envelope }) => ({
  ...envelope,
  data: {
    ...data,
    dependencies: data.dependencies.map(({ interpretedTargetId, ...dependency }) => ({
      ...dependency, interpretedTargetId: interpretedTargetId ?? null,
    })),
    conflicts: data.conflicts.map(({ interpretedTargetId, ...conflict }) => ({
      ...conflict, interpretedTargetId: interpretedTargetId ?? null,
    })),
    ineligibleComponentIds: data.ineligibleComponentIds ?? [],
  },
}));
const releaseEntry = { entryId: z.string(), kind: z.string() };
const entriesResponse = envelope([3, 4], z.looseObject({
  ...identity,
  contentVersion: z.number().optional(),
  entries: z.array(z.looseObject({
    ...releaseEntry,
    operation: z.enum(['add', 'replace']).optional(),
    ordinal: z.number().optional(), defaultEnabled: z.boolean().optional(),
    target: z.object({ packageId: z.string(), entryId: z.string() }).optional(),
  })),
}));
const readmeResponse = envelope([1], z.looseObject({ ...identity, preview: z.string().nullable(), previewTruncated: z.boolean(), rawUrl: z.string() }));
// @daoyuan/domain/modal-asset `workshopModalAssetCodecV4`.
const entryPreviewResponse = envelope([3, 4], z.looseObject({
  ...identity, type: z.literal('workshop'), entryId: z.string(),
  entryType: workshopEntityEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  document: z.record(z.string(), z.unknown()),
}));
const packagePath = (id: string) => `/workshop/api/registry/packages/${encodeURIComponent(id)}`;

// @daoyuan/registry/domain/contracts `registryTargetsResponseEnvelopeSchema`.
const targetsResponse = envelope([1, 2], z.object({
  targets: z.array(z.looseObject({
    kind: z.enum(['core', 'package', 'component']), targetId: z.string(),
    availableVersions: z.array(z.string()), availableVersionsTruncated: z.boolean(),
    knownCoreDependencyPath: z.array(z.looseObject({ declaredById: z.string(), ...relatedPackage })),
  })),
  nextCursor: z.string().nullable(),
}));

const governanceItem = z.object({
  packageRecordId: z.uuidv7(), packageId: z.string(), packageType: packageTypeSchemaV1,
  title: z.string(), publisherDisplayName: z.string().nullable(), firstPublishedAt: z.iso.datetime({ offset: true }),
  latestVersion: z.string(), releaseCount: z.number().int().positive(), availability: z.enum(['available', 'withdrawn']),
  availabilityRevision: z.number().int().nonnegative(), availabilityUpdatedAt: z.iso.datetime({ offset: true }),
});
const governanceResponse = envelope([1], z.object({ items: z.array(governanceItem), nextCursor: z.unknown().nullable() }));
const moderationResponse = envelope([1], z.object({
  sourceCommandSchemaVersion: z.literal(1), mutationId: z.uuidv7(), changed: z.boolean(),
  state: z.object({
    packageRecordId: z.uuidv7(), packageId: z.string(), availability: z.enum(['available', 'withdrawn']),
    availabilityRevision: z.number().int().nonnegative(), availabilityUpdatedAt: z.iso.datetime({ offset: true }),
    deletedAt: z.iso.datetime({ offset: true }).nullable(), updatedAt: z.iso.datetime({ offset: true }),
  }),
}));

export const searchDependencyTargets = Effect.fn('ops-cli.workshop.search-dependency-targets')(function* (client: OperatorClient, query: string, cursor: string | null) {
  const parameters = new URLSearchParams({ schemaVersion: '1', query, limit: '50' });
  if (cursor !== null) parameters.set('cursor', cursor);
  return (yield* awaitPort(client.json({ path: `/workshop/api/registry/targets?${parameters}`, schema: targetsResponse }))).data.data;
});

export const readPackageList = Effect.fn('ops-cli.workshop.read-package-list')(function* (client: OperatorClient, input: Readonly<{
  type: string; query?: string; cursor: string | null;
}>) {
  const query = new URLSearchParams({ schemaVersion: '1', type: input.type, limit: '100' });
  if (input.query !== undefined) query.set('query', input.query);
  if (input.cursor !== null) query.set('cursor', input.cursor);
  return (yield* awaitPort(client.json({ path: `/workshop/api/registry/packages?${query}`, schema: listResponse }))).data.data;
});

export const readAuthoringPackages = Effect.fn('ops-cli.workshop.read-authoring-packages')(function* (client: OperatorClient, input: Readonly<{
  type: string; query?: string; ownership: 'mine' | 'others'; offset: number;
}>) {
  const query = new URLSearchParams({ type: input.type, ownership: input.ownership, offset: String(input.offset), limit: '100' });
  if (input.query !== undefined) query.set('query', input.query);
  return (yield* awaitPort(client.json({ path: `/workshop/api/authoring/dashboard/packages?${query}`, schema: dashboardResponse }))).data.data;
});

export const readPublishedPackage = Effect.fn('ops-cli.workshop.read-published-package')(function* (client: OperatorClient, input: Readonly<{
  package: string; version?: string; readme: boolean; entryId?: string;
}>) {
  let version = input.version;
  if (version === undefined) {
    const detail = (yield* awaitPort(client.json({ path: packagePath(input.package), schema: packageResponse }))).data.data;
    if (detail.packageId !== input.package) return yield* Effect.fail(failed('The package response has a different package identity'));
    if (detail.latestRelease === null) return yield* Effect.fail(failed(`${input.package} has no available release`));
    version = detail.latestRelease.version;
  }
  const path = `${packagePath(input.package)}/releases/${encodeURIComponent(version)}`;
  const overview = (yield* awaitPort(client.json({ path, schema: releaseResponse }))).data.data;
  const relations = (yield* awaitPort(client.json({ path: `${path}/relations`, schema: relationsResponse }))).data.data;
  const entries = (yield* awaitPort(client.json({ path: `${path}/entries`, schema: entriesResponse }))).data.data;
  const readme = input.readme
    ? (yield* awaitPort(client.json({ path: `${path}/readme`, schema: readmeResponse }))).data.data : null;
  for (const part of [overview, relations, entries, ...(readme === null ? [] : [readme])]) {
    if (part.packageId !== input.package || part.version !== version) return yield* Effect.fail(failed('The release partitions have different package or version identities'));
  }
  if (relations.availability !== overview.availability) return yield* Effect.fail(failed('The release availability changed between partition reads; read the package again'));
  const entryPreview = input.entryId === undefined ? null : (yield* awaitPort(client.json({
    path: `${path}/entries/${encodeURIComponent(input.entryId)}/preview`, schema: entryPreviewResponse,
  }))).data.data;
  if (entryPreview !== null && (entryPreview.packageId !== input.package || entryPreview.version !== version || entryPreview.entryId !== input.entryId)) {
    return yield* Effect.fail(failed('The entry preview has a different package, version or entry identity'));
  }
  return { overview, relations, entries: entries.entries, readme, entryPreview };
});

export const readPackageGovernance = Effect.fn('ops-cli.workshop.read-package-governance')(function* (
  client: OperatorClient, packageId: string,
) {
  const query = new URLSearchParams({ schemaVersion: '1', q: packageId, packageType: 'all', deletion: 'all', limit: '100' });
  const response = (yield* awaitPort(client.json({ path: `/workshop/api/admin/packages?${query}`, schema: governanceResponse }))).data.data;
  const matches = response.items.filter((item) => item.packageId === packageId);
  if (matches.length !== 1) return yield* Effect.fail(failed(
    matches.length === 0 ? `Published package ${packageId} was not found in moderation governance` : `Moderation governance returned multiple records for ${packageId}`,
  ));
  return matches[0];
});

export const withdrawPackage = Effect.fn('ops-cli.workshop.withdraw-package')(function* (
  client: OperatorClient,
  input: Readonly<{ packageRecordId: string; availabilityRevision: number; availabilityUpdatedAt: string; mutationId: string; reason: string }>,
) {
  const body = {
    schemaVersion: 1,
    data: {
      mutationId: input.mutationId, packageRecordId: input.packageRecordId,
      expectedAvailability: 'available', expectedAvailabilityRevision: input.availabilityRevision,
      expectedAvailabilityUpdatedAt: input.availabilityUpdatedAt, reason: input.reason,
    },
  };
  return (yield* awaitPort(client.json({
    method: 'DELETE', path: `/workshop/api/admin/packages/${encodeURIComponent(input.packageRecordId)}`,
    body, schema: moderationResponse,
  }))).data.data;
});
