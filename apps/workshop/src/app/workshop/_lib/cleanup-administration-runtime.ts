import 'server-only';

import type {
  WorkshopCleanupAdministrationCollaborators,
} from '@daoyuan/workshop-governance/administration/server/cleanup/drizzle-persistence';
import {
  transitionDisposablePrivateImageToPendingDelete,
} from '@/modules/assets/server/private-image-gc-transition';
import { decodePersistedPublicationFailure } from '@/modules/publication/server/canonical';

/** Assets and Publication operations composed into cleanup administration. */
export const workshopCleanupAdministrationCollaborators:
  WorkshopCleanupAdministrationCollaborators = Object.freeze({
    transitionPrivateImageToPendingDelete: transitionDisposablePrivateImageToPendingDelete,
    decodePublicationFailure: decodePersistedPublicationFailure,
  });
