import 'server-only';

import { notificationAdministrationBackend } from '#workshop/provider/notifications';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { runPromise } from '@daoyuan/effect-kit/run';
import { parseWorkshopJson } from '@/app/workshop/api/_lib/http';
import { requireNotificationAdministrationAccess } from '@daoyuan/workshop-administration/server/access-policy';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { withWorkshopDb } from '@/platform/database';

import { createWorkshopNotificationAdministrationHandlers, createWorkshopNotificationSenderReader } from './handlers';
import { createWorkshopNotificationPeople } from './people';

const people = createWorkshopNotificationPeople(withWorkshopDb);

export const notificationAdministrationHandlers = createWorkshopNotificationAdministrationHandlers({
  environment: process.env,
  evaluateMutation: evaluateWorkshopBrowserMutation,
  parseJson: (request, schema, options) => runPromise(parseWorkshopJson(request, schema, options)),
  requireAccess: (request, environment) => requireNotificationAdministrationAccess(request, workshopReadOnlyRequestIdentity, environment),
  readSender: createWorkshopNotificationSenderReader(workshopReadOnlyRequestIdentity, people),
  people,
  backend: notificationAdministrationBackend,
});
