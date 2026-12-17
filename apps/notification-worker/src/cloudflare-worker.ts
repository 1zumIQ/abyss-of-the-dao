import { handleNotificationRequest } from '@daoyuan/notifications/worker';

export { NotificationAdministration, NotificationFeed, NotificationUser } from '@daoyuan/notifications/worker';

const notificationWorker = {
  fetch: handleNotificationRequest,
};

export default notificationWorker;
