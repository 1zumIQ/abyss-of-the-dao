import type { RuntimeEnvironment } from '@daoyuan/schema/runtime-environment';
import * as z from 'zod';

/** The internal route a Worker calls to refresh consumer pages; the access gate lets only it through. */
export const WORKSHOP_CONSUMER_CACHE_REFRESH_PATH = '/workshop/api/internal/maintenance/consumer-cache';

const workshopMaintenanceSecretSchema = z.base64url()
  .min(16)
  .max(256);

/**
 * The secret internal maintenance requests carry, or null when it is absent or
 * malformed. Preview has its own, so a Production secret never works there.
 */
export function readWorkshopMaintenanceSecret(
  environment: Readonly<{ DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET?: string; CRON_SECRET?: string }>,
  executionEnvironment: RuntimeEnvironment,
): string | null {
  const secret = workshopMaintenanceSecretSchema.safeParse(executionEnvironment === 'preview'
    ? environment.DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET
    : environment.CRON_SECRET);
  return secret.success ? secret.data : null;
}
