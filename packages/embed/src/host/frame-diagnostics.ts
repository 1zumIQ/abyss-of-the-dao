import type { EmbedFrameCopy } from '@daoyuan/embed/host/frame-copy';

const EMBED_STATUS_BADGE_URL = 'https://status.daoyuan.mayuworld.com/badge?theme=light';
const EMBED_IP_CHECK_URL = 'https://check-ip.mayuworld.com';

export const EMBED_FRAME_DIAGNOSTICS_STYLES = `
  .c-dao-modal-frame__diagnostics {
    align-items: center;
    box-sizing: border-box;
    display: grid;
    gap: 0.375rem;
    inline-size: min(100%, 16.1875rem);
    justify-items: center;
  }

  .c-dao-modal-frame__diagnostics-label {
    color: var(--dao-frame-muted);
    font-size: 0.8125rem;
    font-weight: 600;
    inline-size: 100%;
    line-height: 1.4;
    margin: 0;
    text-align: start;
  }

  .c-dao-modal-frame__diagnostics-label--ip {
    margin-block-start: 0.25rem;
  }

  .c-dao-modal-frame__status-badge {
    block-size: 1.875rem;
    border: 0;
    color-scheme: normal;
    display: block;
    inline-size: min(100%, 15.625rem);
  }

  .c-dao-modal-frame__ip-check {
    block-size: auto;
    display: block;
    inline-size: min(100%, 16.1875rem);
  }
`;

/**
 * Fixed, least-privilege diagnostics for a remote embed that never completed
 * the trusted ready handshake. This is deliberately separate from the product
 * iframe so lifecycle and auth wiring can never bind to the status badge.
 */
export function createEmbedFrameDiagnostics(
  document: Document,
  copy: EmbedFrameCopy,
): HTMLElement {
  const diagnostics = document.createElement('aside');
  diagnostics.className = 'c-dao-modal-frame__diagnostics';
  diagnostics.dataset.frameDiagnostics = '';
  diagnostics.setAttribute('aria-label', copy.diagnosticsLabel);

  const wikiStatusLabel = document.createElement('p');
  wikiStatusLabel.className = 'c-dao-modal-frame__diagnostics-label';
  wikiStatusLabel.dataset.frameWikiStatusLabel = '';
  wikiStatusLabel.textContent = copy.wikiStatusLabel;

  const statusFrame = document.createElement('iframe');
  statusFrame.className = 'c-dao-modal-frame__status-badge';
  statusFrame.dataset.frameStatusBadge = '';
  statusFrame.title = copy.statusFrameTitle;
  statusFrame.src = EMBED_STATUS_BADGE_URL;
  statusFrame.setAttribute('width', '250');
  statusFrame.setAttribute('height', '30');
  statusFrame.setAttribute('frameborder', '0');
  statusFrame.setAttribute('scrolling', 'no');
  statusFrame.setAttribute('style', 'color-scheme: normal');
  statusFrame.setAttribute('loading', 'eager');
  statusFrame.setAttribute('referrerpolicy', 'no-referrer');
  statusFrame.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');

  const currentIpLabel = document.createElement('p');
  currentIpLabel.className = [
    'c-dao-modal-frame__diagnostics-label',
    'c-dao-modal-frame__diagnostics-label--ip',
  ].join(' ');
  currentIpLabel.dataset.frameCurrentIpLabel = '';
  currentIpLabel.textContent = copy.currentIpLabel;

  const ipCheck = document.createElement('img');
  ipCheck.className = 'c-dao-modal-frame__ip-check';
  ipCheck.src = EMBED_IP_CHECK_URL;
  ipCheck.alt = copy.ipCheckAlt;
  ipCheck.width = 259;
  ipCheck.height = 20;
  ipCheck.referrerPolicy = 'no-referrer';

  diagnostics.append(wikiStatusLabel, statusFrame, currentIpLabel, ipCheck);
  return diagnostics;
}
