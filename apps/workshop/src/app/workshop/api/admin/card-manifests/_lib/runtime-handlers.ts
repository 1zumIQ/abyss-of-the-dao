import 'server-only';

import {
  readCardManifestAdministrationView,
  requireCardManifestAdministrationAccess,
} from '@/modules/administration/server';

import { createWorkshopCardManifestAdminHttpHandlers } from './handlers';

export const workshopCardManifestAdminHttpHandlers =
  createWorkshopCardManifestAdminHttpHandlers({
    environment: process.env,
    requireAccess: requireCardManifestAdministrationAccess,
    readView: readCardManifestAdministrationView,
  });
