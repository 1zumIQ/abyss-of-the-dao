import {
  listWorkshopPackageReleaseGovernanceQuerySchemaV1,
} from '@daoyuan/workshop-governance/moderation/domain';

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

function single(params: SearchParams, key: string): string | undefined | null {
  const value = params[key];
  return Array.isArray(value) ? null : value;
}

export function parsePackageReleaseGovernancePageQuery(params: SearchParams) {
  const allowed = new Set(['cursorPublishedAt', 'cursorReleaseId']);
  if (Object.keys(params).some((key) => !allowed.has(key))) return null;
  const cursorPublishedAt = single(params, 'cursorPublishedAt');
  const cursorReleaseId = single(params, 'cursorReleaseId');
  if (
    cursorPublishedAt === null
    || cursorReleaseId === null
    || ((cursorPublishedAt === undefined) !== (cursorReleaseId === undefined))
  ) {
    return null;
  }
  const parsed = listWorkshopPackageReleaseGovernanceQuerySchemaV1.safeParse({
    cursor: cursorPublishedAt && cursorReleaseId
      ? { publishedAt: cursorPublishedAt, releaseId: cursorReleaseId }
      : null,
    limit: 50,
  });
  return parsed.success ? parsed.data : null;
}
