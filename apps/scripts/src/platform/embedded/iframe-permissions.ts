/**
 * Chrome renamed Local Network Access while splitting loopback from LAN.
 * Delegate every shipped spelling so the browser can request user consent.
 */
export const IFRAME_LOCAL_NETWORK_PERMISSIONS = Object.freeze([
  'local-network-access',
  'local-network',
  'loopback-network',
] as const);
