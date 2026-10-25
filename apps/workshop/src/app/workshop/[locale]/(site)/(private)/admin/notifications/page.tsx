import { requireWorkshopZone } from '@/app/workshop/_lib/private-page-loader';
import { createPrivateWorkshopPageRequest } from '@/app/workshop/_lib/private-page-request';
import { requireNotificationAdministrationAccess } from '@daoyuan/workshop-governance/administration/server/access-policy';
import { isAuthenticWorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain/contracts';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { NotificationAdministrationPage } from '@/modules/notifications/ui/administration-page';

export default async function NotificationsPage() {
  requireWorkshopZone();
  const request = await createPrivateWorkshopPageRequest('/workshop/admin/notifications');
  try {
    await requireNotificationAdministrationAccess(request, workshopReadOnlyRequestIdentity);
  } catch (error) {
    if (!isAuthenticWorkshopIdentityError(error)) throw error;
    return <NotificationAdministrationPage accessFailure={error.code === 'AUTHENTICATION_REQUIRED' ? 'loginRequired' : 'denied'} />;
  }
  return <NotificationAdministrationPage />;
}
