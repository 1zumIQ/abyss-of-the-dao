import { describe, expect, it } from 'vitest';

import { notificationDevelopmentProxy } from './notification-development-proxy';

describe('notification development proxy', () => {
  it('forwards HTTP and socket upgrades to a loopback Worker with the public headers intact', () => {
    const proxy = notificationDevelopmentProxy({ NOTIFICATIONS_ZONE_ORIGIN: 'http://127.0.0.1:3004' });
    const [pattern, options] = Object.entries(proxy)[0]!;
    expect(options).toMatchObject({ target: 'http://127.0.0.1:3004', changeOrigin: false, ws: true });
    const matcher = new RegExp(pattern);
    expect(matcher.test('/api/notifications/v1/feed')).toBe(true);
    expect(matcher.test('/api/notifications')).toBe(true);
    expect(matcher.test('/api/notifications-other')).toBe(false);
  });

  it('proxies nothing without a loopback origin', () => {
    expect(notificationDevelopmentProxy({})).toEqual({});
    expect(notificationDevelopmentProxy({ NOTIFICATIONS_ZONE_ORIGIN: 'https://daoyuan.mayuworld.com' })).toEqual({});
    expect(notificationDevelopmentProxy({ NOTIFICATIONS_ZONE_ORIGIN: 'not a url' })).toEqual({});
  });
});
