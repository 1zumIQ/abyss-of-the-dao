import { listWorkshopPublishersQuerySchemaV1 } from '@daoyuan/workshop-governance/identity/domain';
import {
  listWorkshopPackageGovernanceQuerySchemaV1,
  listWorkshopPackageReleaseGovernanceQuerySchemaV1,
  WorkshopPackageGovernanceSchemaVersion,
  WorkshopPackageReleaseGovernanceSchemaVersion,
} from '@daoyuan/workshop-governance/moderation/domain';

import { queryLimit, readWorkshopQuery, type WorkshopQuerySource } from './query';

export function parsePublisherListQuery(source: WorkshopQuerySource) {
  const keys = ['q', 'status', 'role', 'cursor'];
  const values = readWorkshopQuery(source, source instanceof Request ? [...keys, 'limit'] : keys);
  if (!values) return null;
  const parsed = listWorkshopPublishersQuerySchemaV1.safeParse({
    search: values.get('q'),
    status: values.get('status'),
    role: values.get('role'),
    cursor: values.get('cursor'),
    limit: queryLimit(values.get('limit')),
  });
  return parsed.success ? parsed.data : null;
}

// A page URL with both cursor fields present but one empty opens the first page.
// API clients must supply valid values for both fields. Both readers reject partial pairs.
function listCursor(source: WorkshopQuerySource, cursor: Record<string, string | undefined>) {
  const values = Object.values(cursor);
  if (values.every(value => value === undefined)) return null;
  if (!(source instanceof Request) && !values.includes(undefined) && values.includes('')) return null;
  return cursor;
}

export function parsePackageGovernanceQuery(source: WorkshopQuerySource) {
  const keys = ['q', 'packageType', 'deletion', 'cursorFirstPublishedAt', 'cursorPackageId'];
  const values = readWorkshopQuery(source, source instanceof Request ? [...keys, 'schemaVersion', 'limit'] : keys);
  if (!values) return null;
  const version = values.get('schemaVersion');
  if (version !== undefined && version !== '1' && version !== String(WorkshopPackageGovernanceSchemaVersion)) return null;
  const parsed = listWorkshopPackageGovernanceQuerySchemaV1.safeParse({
    search: values.get('q'),
    packageType: values.get('packageType'),
    deletion: values.get('deletion'),
    cursor: listCursor(source, {
      firstPublishedAt: values.get('cursorFirstPublishedAt'), packageId: values.get('cursorPackageId'),
    }),
    limit: queryLimit(values.get('limit')),
  });
  return parsed.success ? parsed.data : null;
}

export function parseReleaseGovernanceQuery(source: WorkshopQuerySource) {
  const keys = ['cursorPublishedAt', 'cursorReleaseId'];
  const values = readWorkshopQuery(source, source instanceof Request ? [...keys, 'schemaVersion', 'limit'] : keys);
  if (!values) return null;
  const version = values.get('schemaVersion');
  if (version !== undefined && version !== String(WorkshopPackageReleaseGovernanceSchemaVersion)) return null;
  const parsed = listWorkshopPackageReleaseGovernanceQuerySchemaV1.safeParse({
    cursor: listCursor(source, { publishedAt: values.get('cursorPublishedAt'), releaseId: values.get('cursorReleaseId') }),
    limit: queryLimit(values.get('limit')),
  });
  return parsed.success ? parsed.data : null;
}

/** The core version a card manifest view shows; undefined is the current one, null an unusable query. */
export function parseCardManifestCoreVersion(source: WorkshopQuerySource): string | undefined | null {
  const values = readWorkshopQuery(source, ['coreVersion']);
  return values && values.get('coreVersion');
}
