/**
 * Controlled desktop-browser model of the documented Tauri layout ABI.
 * Source: TauriTavern 3a8c5401c859ac15ac11f3339846360615232896,
 * docs/API/Layout.md and mobile-geometry-firewall.js (root + fullscreen rules).
 * Native acceptance loads the installed app's real classifier/firewall instead.
 * This model deliberately does not claim to reproduce WKWebView env() values.
 */
export const tauriLayoutContractStyles = `
  html, body {
    height: var(--tt-base-viewport-height, 100dvh) !important;
    min-height: var(--tt-base-viewport-height, 100dvh) !important;
  }
  html { transform: none !important; perspective: none !important; }
  [data-tt-mobile-surface="fullscreen-window"] {
    position: fixed !important;
    top: max(var(--tt-inset-top), 0px) !important;
    right: max(var(--tt-inset-right), 0px) !important;
    bottom: max(var(--tt-viewport-bottom-inset, var(--tt-inset-bottom)), 0px) !important;
    left: max(var(--tt-inset-left), 0px) !important;
    width: auto !important; height: auto !important;
    max-width: none !important; max-height: none !important;
    min-width: 0 !important; min-height: 0 !important;
    margin: 0 !important;
  }
`;
