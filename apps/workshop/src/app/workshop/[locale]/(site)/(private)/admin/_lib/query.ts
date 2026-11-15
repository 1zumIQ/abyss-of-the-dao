import {
  listWorkshopAdminHistoryQuerySchemaV1,
  listWorkshopPublisherReleasesQuerySchemaV1,
  listWorkshopPublishersQuerySchemaV1,
  type ListWorkshopAdminHistoryQueryV1,
  type ListWorkshopPublisherReleasesQueryV1,
  type ListWorkshopPublishersQueryV1,
} from '@daoyuan/workshop-governance/identity/domain';

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

function single(params: SearchParams, key: string): string | undefined | null {
  const value = params[key];
  if (Array.isArray(value)) return null;
  return value;
}

function hasOnly(params: SearchParams, allowed: ReadonlySet<string>): boolean {
  return Object.keys(params).every((key) => allowed.has(key));
}

export function parsePublisherAdministrationListQuery(
  params: SearchParams,
): ListWorkshopPublishersQueryV1 | null {
  if (!hasOnly(params, new Set(['cursor', 'q', 'role', 'status']))) return null;
  const cursor = single(params, 'cursor');
  const search = single(params, 'q');
  const role = single(params, 'role');
  const status = single(params, 'status');
  if (cursor === null || search === null || role === null || status === null) return null;
  const parsed = listWorkshopPublishersQuerySchemaV1.safeParse({
    search: search ?? '',
    cursor: cursor ?? null,
    role: role ?? 'all',
    status: status ?? 'all',
    limit: 50,
  });
  return parsed.success ? parsed.data : null;
}

export type PublisherAdministrationDetailQueries = Readonly<{
  punishments: ListWorkshopAdminHistoryQueryV1;
  releases: ListWorkshopPublisherReleasesQueryV1;
  roles: ListWorkshopAdminHistoryQueryV1;
}>;

function historyQuery(
  occurredAt: string | undefined,
  eventId: string | undefined,
): ListWorkshopAdminHistoryQueryV1 | null {
  if ((occurredAt === undefined) !== (eventId === undefined)) return null;
  const parsed = listWorkshopAdminHistoryQuerySchemaV1.safeParse({
    cursor: occurredAt && eventId ? { occurredAt, eventId } : null,
    limit: 30,
  });
  return parsed.success ? parsed.data : null;
}

export function parsePublisherAdministrationDetailQueries(
  params: SearchParams,
): PublisherAdministrationDetailQueries | null {
  const allowed = new Set([
    'punishmentCursorEventId',
    'punishmentCursorOccurredAt',
    'releaseCursorPackageId',
    'releaseCursorPublishedAt',
    'releaseCursorVersion',
    'roleCursorEventId',
    'roleCursorOccurredAt',
  ]);
  if (!hasOnly(params, allowed)) return null;
  const punishmentCursorOccurredAt = single(params, 'punishmentCursorOccurredAt');
  const punishmentCursorEventId = single(params, 'punishmentCursorEventId');
  const roleCursorOccurredAt = single(params, 'roleCursorOccurredAt');
  const roleCursorEventId = single(params, 'roleCursorEventId');
  const releaseCursorPublishedAt = single(params, 'releaseCursorPublishedAt');
  const releaseCursorPackageId = single(params, 'releaseCursorPackageId');
  const releaseCursorVersion = single(params, 'releaseCursorVersion');
  if (
    punishmentCursorOccurredAt === null
    || punishmentCursorEventId === null
    || roleCursorOccurredAt === null
    || roleCursorEventId === null
    || releaseCursorPublishedAt === null
    || releaseCursorPackageId === null
    || releaseCursorVersion === null
  ) return null;

  const punishments = historyQuery(
    punishmentCursorOccurredAt,
    punishmentCursorEventId,
  );
  const roles = historyQuery(roleCursorOccurredAt, roleCursorEventId);
  const releaseValues = [
    releaseCursorPublishedAt,
    releaseCursorPackageId,
    releaseCursorVersion,
  ];
  const populatedReleaseFields = releaseValues.filter((value) => value !== undefined).length;
  if (populatedReleaseFields !== 0 && populatedReleaseFields !== 3) return null;
  const releases = listWorkshopPublisherReleasesQuerySchemaV1.safeParse({
    cursor: populatedReleaseFields === 3 ? {
      publishedAt: releaseCursorPublishedAt,
      packageId: releaseCursorPackageId,
      version: releaseCursorVersion,
    } : null,
    limit: 30,
  });
  if (!punishments || !roles || !releases.success) return null;
  return { punishments, releases: releases.data, roles };
}

export function parseCardManifestCoreVersion(
  params: SearchParams,
): string | undefined | null {
  if (!hasOnly(params, new Set(['coreVersion']))) return null;
  return single(params, 'coreVersion');
}
