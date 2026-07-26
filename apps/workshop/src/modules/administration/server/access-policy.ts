import 'server-only';

import {
  requireWorkshopCapability,
  WorkshopIdentityError,
} from '@/modules/identity/domain';
import {
  hasWorkshopPrimarySession,
  workshopRequestIdentity,
} from '@/modules/identity/server';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

/**
 * Administration never accepts the embed-session fallback. Run this before
 * resolving administrator-only resource identifiers or invoking RBAC services.
 */
export async function requirePrimaryAdministrationSession(
  request: Request,
  environment: WorkshopEnvironment = process.env,
): Promise<void> {
  if (await hasWorkshopPrimarySession(request, environment)) return;
  throw new WorkshopIdentityError(
    'AUTHENTICATION_REQUIRED',
    'A verified primary Discord session is required for Workshop administration',
  );
}

export async function requireCardManifestAdministrationAccess(
  request: Request,
  environment: WorkshopEnvironment = process.env,
): Promise<void> {
  await requirePrimaryAdministrationSession(request, environment);
  const actor = await workshopRequestIdentity.readActor(request, environment);
  if (!actor) {
    throw new WorkshopIdentityError(
      'AUTHENTICATION_REQUIRED',
      'A provisioned Workshop profile is required for administration',
    );
  }
  requireWorkshopCapability(actor, 'manage_dlc');
}
