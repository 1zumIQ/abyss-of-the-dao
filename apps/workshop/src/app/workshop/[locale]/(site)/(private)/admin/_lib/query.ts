import {
  listWorkshopAdminHistoryQuerySchemaV1,
  listWorkshopPublisherWorksQuerySchemaV1,
} from '@daoyuan/workshop-governance/identity/domain';
import { readWorkshopQuery, type WorkshopSearchParams } from '@/app/workshop/_lib/query';

function historyQuery(
  occurredAt: string | undefined,
  eventId: string | undefined,
) {
  if ((occurredAt === undefined) !== (eventId === undefined)) return null;
  const parsed = listWorkshopAdminHistoryQuerySchemaV1.safeParse({
    cursor: occurredAt && eventId ? { occurredAt, eventId } : null,
    limit: 30,
  });
  return parsed.success ? parsed.data : null;
}

export function parsePublisherAdministrationDetailQueries(
  params: WorkshopSearchParams,
) {
  const values = readWorkshopQuery(params, [
    'punishmentCursorEventId', 'punishmentCursorOccurredAt',
    'roleCursorEventId', 'roleCursorOccurredAt',
    'workCursorLastPublishedAt', 'workCursorPackageId',
  ]);
  if (!values) return null;
  const workCursorLastPublishedAt = values.get('workCursorLastPublishedAt');
  const workCursorPackageId = values.get('workCursorPackageId');
  const punishments = historyQuery(
    values.get('punishmentCursorOccurredAt'),
    values.get('punishmentCursorEventId'),
  );
  const roles = historyQuery(values.get('roleCursorOccurredAt'), values.get('roleCursorEventId'));
  if ((workCursorLastPublishedAt === undefined) !== (workCursorPackageId === undefined)) return null;
  const works = listWorkshopPublisherWorksQuerySchemaV1.safeParse({
    cursor: workCursorLastPublishedAt && workCursorPackageId ? {
      lastPublishedAt: workCursorLastPublishedAt,
      packageId: workCursorPackageId,
    } : null,
    limit: 30,
  });
  if (!punishments || !roles || !works.success) return null;
  return { punishments, roles, works: works.data };
}

export function parseCardManifestCoreVersion(
  params: WorkshopSearchParams,
): string | undefined | null {
  const values = readWorkshopQuery(params, ['coreVersion']);
  return values && values.get('coreVersion');
}
