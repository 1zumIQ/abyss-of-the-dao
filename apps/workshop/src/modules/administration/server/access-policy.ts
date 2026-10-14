import 'server-only';

import {
  requireWorkshopCapability,
  WorkshopIdentityError,
} from '@/modules/identity/domain';
import {
  hasWorkshopPrimarySession,
  type WorkshopReadOnlyRequestIdentity,
} from '@/modules/identity/server/read-only-identity';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type WorkshopActorReader = Pick<WorkshopReadOnlyRequestIdentity<unknown>, 'readActor'>;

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
  requestIdentity: WorkshopActorReader,
  environment: WorkshopEnvironment = process.env,
): Promise<void> {
  await requirePrimaryAdministrationSession(request, environment);
  const actor = await requestIdentity.readActor(request, environment);
  if (!actor) {
    throw new WorkshopIdentityError(
      'FORBIDDEN',
      'Workshop administration permission is required',
    );
  }
  requireWorkshopCapability(actor, 'manage_dlc');
}

/** Notifications are managed by current active administrators with a primary session. */
export async function requireNotificationAdministrationAccess(
  request: Request,
  requestIdentity: WorkshopActorReader,
  environment: WorkshopEnvironment = process.env,
): Promise<void> {
  await requirePrimaryAdministrationSession(request, environment);
  const actor = await requestIdentity.readActor(request, environment);
  if (!actor) {
    throw new WorkshopIdentityError('FORBIDDEN', 'Notification administration permission is required');
  }
  requireWorkshopCapability(actor, 'manage_notifications');
}
