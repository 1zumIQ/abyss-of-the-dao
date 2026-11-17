import {
  listWorkshopPackageGovernanceQuerySchemaV1,
  type ListWorkshopPackageGovernanceQueryV1,
} from '@daoyuan/workshop-governance/moderation/domain';

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

function single(params: SearchParams, key: string): string | undefined | null {
  const value = params[key];
  if (Array.isArray(value)) return null;
  return value;
}

export function parsePackageGovernancePageQuery(
  params: SearchParams,
): ListWorkshopPackageGovernanceQueryV1 | null {
  const allowed = new Set([
    'q',
    'packageType',
    'deletion',
    'cursorFirstPublishedAt',
    'cursorPackageId',
  ]);
  if (Object.keys(params).some((key) => !allowed.has(key))) return null;
  const search = single(params, 'q');
  const packageType = single(params, 'packageType');
  const deletion = single(params, 'deletion');
  const cursorFirstPublishedAt = single(params, 'cursorFirstPublishedAt');
  const cursorPackageId = single(params, 'cursorPackageId');
  if (
    search === null
    || packageType === null
    || deletion === null
    || cursorFirstPublishedAt === null
    || cursorPackageId === null
    || ((cursorFirstPublishedAt === undefined) !== (cursorPackageId === undefined))
  ) return null;
  const parsed = listWorkshopPackageGovernanceQuerySchemaV1.safeParse({
    search: search ?? '',
    packageType: packageType ?? 'all',
    deletion: deletion ?? 'all',
    cursor: cursorFirstPublishedAt && cursorPackageId ? {
      firstPublishedAt: cursorFirstPublishedAt,
      packageId: cursorPackageId,
    } : null,
    limit: 50,
  });
  return parsed.success ? parsed.data : null;
}
