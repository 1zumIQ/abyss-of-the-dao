import { requireWorkshopZone } from '@/app/workshop/_lib/private-page-loader';
import { createPrivateWorkshopPageRequest, workshopPageRequestIdentity } from '@/app/workshop/_lib/private-page-request';
import { requireNotificationAdministrationAccess } from '@daoyuan/workshop-governance/administration/server/access-policy';
import { isAuthenticWorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain/contracts';

import { WorkshopNotificationAdministration } from './_components/WorkshopNotificationAdministration';

export default async function NotificationsPage() {
  requireWorkshopZone();
  const request = await createPrivateWorkshopPageRequest('/workshop/admin/notifications');
  try {
    await requireNotificationAdministrationAccess(request, workshopPageRequestIdentity);
  } catch (error) {
    if (!isAuthenticWorkshopIdentityError(error)) throw error;
    return <WorkshopNotificationAdministration accessFailure={error.code === 'AUTHENTICATION_REQUIRED' ? 'loginRequired' : 'denied'} />;
  }
  return <WorkshopNotificationAdministration />;
}
