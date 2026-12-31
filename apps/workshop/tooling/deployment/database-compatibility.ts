import { WORKSHOP_DATABASE_COLUMNS_PATH } from '@daoyuan/content/workshop-identity';
import {
  missingWorkshopSchemaColumns,
  workshopSchemaColumnsCodec,
} from '@daoyuan/database/workshop/schema-columns';

/**
 * Whether the running version predates the route: its own access gate asks for
 * a session, or its zone is disabled. A 403 is a version that has the route
 * while Production is closed for maintenance, so nothing was compared.
 */
function lacksRoute(response: Response) {
  return [401, 404].includes(response.status) && response.headers.get('X-Daoyuan-Zone') === 'workshop';
}

/**
 * Refuses a version whose tables or columns the target database lacks. The
 * running Worker reads them, because builds hold no database credential.
 */
export async function proveWorkshopDatabase(siteOrigin: string | undefined, request: typeof fetch = fetch) {
  const response = await request(new URL(WORKSHOP_DATABASE_COLUMNS_PATH, siteOrigin), {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30000),
  });
  if (lacksRoute(response)) return 'unsupported';
  if (!response.ok) throw new Error('Workshop database schema read failed: ' + response.status);
  const missing = missingWorkshopSchemaColumns(workshopSchemaColumnsCodec.decode(await response.json()).data);
  if (missing.length) {
    throw new Error('Apply the pending Workshop migrations, then deploy again. The database lacks ' + missing.join(', '));
  }
  return 'compatible';
}
