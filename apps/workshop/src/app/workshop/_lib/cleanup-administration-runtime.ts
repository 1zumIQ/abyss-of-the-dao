import 'server-only';

import type {
  WorkshopCleanupAdministrationCollaborators,
  WorkshopScriptReviewReportCleanupCollaborators,
} from '@daoyuan/workshop-administration/server/cleanup/drizzle-persistence';
import {
  privateObjectHeldByReadyUpload,
  transitionDisposablePrivateImageToPendingDelete,
} from '@daoyuan/assets/server/private-image-gc-transition';
import { promiseFunction } from '@daoyuan/effect-kit/ports';
import { decodePersistedPublicationFailure } from '@daoyuan/publication/server/canonical';
import {
  listOverdueScriptReviewReportCleanupPackages,
  lockScriptReviewReportCleanupPackage,
} from '@daoyuan/script-review/server/drizzle-report-cleanup-administration';

/** Assets, Publication and Script Review operations composed into cleanup administration. */
export const workshopCleanupAdministrationCollaborators:
  WorkshopCleanupAdministrationCollaborators & WorkshopScriptReviewReportCleanupCollaborators = Object.freeze({
    transitionPrivateImageToPendingDelete: promiseFunction(transitionDisposablePrivateImageToPendingDelete),
    privateObjectHeldByReadyUpload,
    decodePublicationFailure: decodePersistedPublicationFailure,
    listOverdueScriptReviewReportCleanupPackages,
    lockScriptReviewReportCleanupPackage,
  });
