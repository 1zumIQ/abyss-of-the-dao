import 'server-only';

import {
  AUTH_RESULT_CHANNEL_NAME,
  encodeAuthResultChannelMessage,
  encodeAuthResultMessage,
  type AuthResultMessage,
} from '@daoyuan/auth/contracts';

import { safeJson } from './script-json';

/**
 * Delivers a `popup` result to the page of an older release that opened it;
 * no current page starts one. Remove this file with the popup start mode, its
 * OAuth state and the embed grant, once the retirement condition of the
 * popup rows in packages/auth/README.md is recorded as met.
 *
 * The page bytes are a shipped response, so the reasons for the script's empty
 * catches live here: an opener that refuses access leaves the result channel to
 * deliver, and without that channel the opener's own deadline ends the attempt.
 */
export function popupDeliveryScript(targetOrigin: string, message: AuthResultMessage): string {
  const channelMessage = message.requestId
    ? encodeAuthResultChannelMessage(message.requestId, message)
    : null;
  return `
    const message = ${safeJson(encodeAuthResultMessage(message))};
    let delivered = false;
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(message, ${safeJson(targetOrigin)});
        delivered = true;
      }
    } catch {}
    if (!delivered && ${channelMessage ? 'true' : 'false'}) {
      try {
        const channel = new BroadcastChannel(${safeJson(AUTH_RESULT_CHANNEL_NAME)});
        channel.postMessage(${safeJson(channelMessage)});
        window.setTimeout(() => channel.close(), 150);
      } catch {}
    }
    if (delivered && ${message.surface === 'embed' ? 'false' : 'true'}) {
      // Embeds close from their original page only after session confirmation;
      // a posted grant alone cannot prove that iframe Cookies are usable.
      window.setTimeout(() => window.close(), 150);
    }
  `;
}
