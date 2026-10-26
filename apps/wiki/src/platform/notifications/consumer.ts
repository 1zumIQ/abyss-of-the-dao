import 'server-only';

import { createNotificationConsumer } from '@daoyuan/notifications/server';
import { getNotificationBindings } from '#wiki/provider/notifications';

import { wikiNotificationFailures } from './failures';

export const wikiNotificationConsumer = createNotificationConsumer({
  readBindings: getNotificationBindings,
  failures: wikiNotificationFailures,
});
