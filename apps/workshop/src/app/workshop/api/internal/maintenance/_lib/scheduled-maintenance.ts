import 'server-only';

import { createWorkshopScheduledMaintenance } from '@daoyuan/workshop-administration/server/cleanup/scheduled-maintenance';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { workshopCleanupAdministrationCollaborators } from '@/app/workshop/_lib/cleanup-administration-runtime';
import { reconcileWorkshopCleanupOutbox } from '@/platform/cleanup/reconciliation';
import { withWorkshopDb } from '@/platform/database';

/** Configured Cron delivery; the cleanup capability owns lane recovery and overdue policy. */
export const runWorkshopScheduledMaintenance = createWorkshopScheduledMaintenance({
  withDatabase: withWorkshopDb,
  reconcileOutbox: reconcileWorkshopCleanupOutbox,
  decodePublicationFailure: workshopCleanupAdministrationCollaborators.decodePublicationFailure,
  privateObjectHeldByReadyUpload: workshopCleanupAdministrationCollaborators.privateObjectHeldByReadyUpload,
  scriptReviewReportReaders: workshopCleanupAdministrationCollaborators,
  reportFailure: reportWorkshopFailure,
});
