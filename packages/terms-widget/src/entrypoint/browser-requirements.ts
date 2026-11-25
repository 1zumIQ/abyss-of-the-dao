import type { EmbedCapability } from '@daoyuan/embed/host/capabilities';

/**
 * Engine features the Term Widget needs without a fallback. The runtime skips
 * installation when one is missing, and preview diagnostics name the missing
 * features. Pointer events and module scripts have fallbacks, so they are
 * diagnostic facts only.
 */
export const TERM_WIDGET_REQUIRED_CAPABILITIES = Object.freeze([
  'customElements',
  'shadowRoot',
  'attachShadow',
  'mutationObserver',
] as const satisfies readonly EmbedCapability[]);
