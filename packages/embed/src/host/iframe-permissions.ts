/**
 * Chrome renamed Local Network Access while splitting loopback from LAN.
 * Delegate every shipped spelling so the browser can request user consent.
 */
export const IFRAME_LOCAL_NETWORK_PERMISSIONS = Object.freeze([
  'local-network-access',
  'local-network',
  'loopback-network',
] as const);

/**
 * The sandbox of a frame that shows a DaoYuan embed page, the same in every
 * host. It leaves out `allow-top-navigation`: an embed never navigates its host.
 */
export const EMBED_FRAME_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups '
  + 'allow-popups-to-escape-sandbox allow-storage-access-by-user-activation';

/** What an embed page may use on every host; a third-party host adds the local network grants above. */
export const EMBED_FRAME_PERMISSIONS = Object.freeze([
  'clipboard-write',
  'fullscreen',
  'storage-access',
  'web-share',
] as const);
