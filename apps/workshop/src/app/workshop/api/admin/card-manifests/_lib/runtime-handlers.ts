import 'server-only';

import {
  readCardManifestAdministrationView,
} from '@/modules/administration/server/card-manifest';
import {
  requireCardManifestAdministrationAccess,
} from '@/modules/administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopCardManifestAdminHttpHandlers } from './handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopCardManifestAdminHttpHandlers =
  createWorkshopCardManifestAdminHttpHandlers({
    environment: process.env,
    requireAccess: (request, environment) => (
      requireCardManifestAdministrationAccess(
        request,
        requestIdentity,
        environment,
      )
    ),
    readView: readCardManifestAdministrationView,
  });
