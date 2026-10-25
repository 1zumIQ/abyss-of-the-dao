import 'server-only';

import { notificationAdministrationBackend } from '#workshop/provider/notifications';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { parseWorkshopJson } from '@/app/workshop/api/_lib/http';
import { requireNotificationAdministrationAccess } from '@daoyuan/workshop-governance/administration/server/access-policy';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { createNotificationAdministrationHandlers } from '@/modules/notifications/server/handlers';

export const notificationAdministrationHandlers = createNotificationAdministrationHandlers({
  environment: process.env,
  evaluateMutation: evaluateWorkshopBrowserMutation,
  parseJson: parseWorkshopJson,
  requireAccess: (request, environment) => requireNotificationAdministrationAccess(request, workshopReadOnlyRequestIdentity, environment),
  backend: notificationAdministrationBackend,
});
