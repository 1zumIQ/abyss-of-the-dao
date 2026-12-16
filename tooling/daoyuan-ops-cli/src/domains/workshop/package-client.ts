import { failed } from '@daoyuan/cli/operation';
import type { OperatorClient } from '@daoyuan/cli/operator';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, workshopEntityEntryKindSchemaAt } from '@daoyuan/domain/entry-content';
import { packageTypeSchemaV1 } from '@daoyuan/domain/mod-content/manifest';
import { z } from 'zod';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

// Mirrors @daoyuan/registry/domain/contracts and @daoyuan/editor/authoring/domain/dashboard-page.
// See client.ts for why the CLI keeps small local projections of these wire contracts.
const envelope = <Data extends z.ZodType>(version: number, data: Data) => z.object({ schemaVersion: z.literal(version), data });
const releaseSummary = z.looseObject({ version: z.string(), displayName: z.string(), summary: z.string(), publishedAt: z.string() });
const packageItem = z.looseObject({ packageId: z.string(), type: packageTypeSchemaV1, latestRelease: releaseSummary });
const listResponse = envelope(1, z.object({ items: z.array(packageItem), nextCursor: z.string().nullable() }));
const dashboardResponse = envelope(1, z.looseObject({
  packages: z.array(z.looseObject({
    packageRecordId: z.uuidv7(), packageId: z.string(), packageType: packageTypeSchemaV1,
    displayName: z.string(), stage: z.string(), version: z.string().nullable(),
    actions: z.array(z.looseObject({ kind: z.string() })),
  })),
  pagination: z.object({ totalCount: z.number().int().nonnegative() }),
}));
const release = z.looseObject({
  packageId: z.string(), type: packageTypeSchemaV1, version: z.string(),
  availability: z.enum(['available', 'yanked']), displayName: z.string(), summary: z.string(),
  contentCounts: z.record(z.string(), z.number().int().nonnegative()),
  relationCounts: z.object({ dependencies: z.number(), conflicts: z.number() }),
  publishedAt: z.string(),
});
const packageResponse = envelope(4, z.looseObject({ packageId: z.string(), latestRelease: release.nullable() }));
const releaseResponse = envelope(4, release);
const identity = { packageId: z.string(), version: z.string() };
const relationsResponse = envelope(2, z.looseObject({
  ...identity,
  availability: z.enum(['available', 'yanked']),
  dependencies: z.array(z.object({ targetId: z.string(), range: z.string(), interpretedTargetId: z.string().nullable() })),
  conflicts: z.array(z.object({ targetId: z.string(), range: z.string(), interpretedTargetId: z.null() })),
  ineligibleComponentIds: z.array(z.string()),
  truncated: z.boolean(),
}));
const entriesResponse = envelope(4, z.looseObject({
  ...identity,
  entries: z.array(z.discriminatedUnion('operation', [
    z.object({ operation: z.literal('add'), entryId: z.string(), kind: z.string(), ordinal: z.number(), defaultEnabled: z.boolean() }),
    z.object({ operation: z.literal('replace'), entryId: z.string(), kind: z.string(), target: z.object({ packageId: z.string(), entryId: z.string() }) }),
  ])),
}));
const readmeResponse = envelope(1, z.looseObject({ ...identity, preview: z.string().nullable(), previewTruncated: z.boolean(), rawUrl: z.string() }));
// @daoyuan/domain/modal-asset `workshopModalAssetCodecV4`.
const entryPreviewResponse = envelope(4, z.looseObject({
  ...identity, type: z.literal('workshop'), entryId: z.string(),
  entryType: workshopEntityEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  document: z.record(z.string(), z.unknown()),
}));
const packagePath = (id: string) => `/workshop/api/registry/packages/${encodeURIComponent(id)}`;

// @daoyuan/registry/domain/contracts `registryTargetsResponseEnvelopeSchema`.
const targetsResponse = envelope(2, z.object({
  targets: z.array(z.looseObject({
    kind: z.enum(['core', 'package']), targetId: z.string(),
    availableVersions: z.array(z.string()), availableVersionsTruncated: z.boolean(),
    knownCoreDependencyPath: z.array(z.looseObject({ declaredById: z.string(), targetId: z.string(), range: z.string() })),
  })),
  nextCursor: z.string().nullable(),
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
