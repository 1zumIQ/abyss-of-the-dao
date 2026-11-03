import {
  handleNotificationRequest,
  type NotificationWorkerEnvironment,
} from '@daoyuan/notifications/worker';

export { NotificationAdministration, NotificationFeed, NotificationUser } from '@daoyuan/notifications/worker';

const notificationWorker = {
  fetch: (request: Request, environment: NotificationWorkerEnvironment) => handleNotificationRequest(request, environment),
};

export default notificationWorker;
