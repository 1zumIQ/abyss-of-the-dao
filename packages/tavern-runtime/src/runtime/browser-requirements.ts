import type { EmbedCapability } from '@daoyuan/embed/host/capabilities';

/**
 * Engine features the Tavern Workshop host uses without a fallback: owner-realm
 * cloning, cancellation reasons, the frame's message port and random session
 * identities. Bootstrap checks them on the Tavern page before the controller
 * loads, and connection failures list the ones still missing. The Workshop
 * frame checks its own preview requirements when preview starts.
 */
export const WORKSHOP_TAVERN_REQUIRED_CAPABILITIES = Object.freeze([
  'structuredClone',
  'abortSignalReason',
  'messageChannel',
  'cryptoRandomValues',
] as const satisfies readonly EmbedCapability[]);
