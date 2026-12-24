import { SUPPORTED_LOCALES, translate, type Locale } from '@daoyuan/i18n/core';
import { callbackMessages } from './callback-messages';
import 'server-only';

import {
  AUTH_POPUP_MESSAGE_TYPE,
  AUTH_SESSION_STORAGE_RESULT_KEY,
  encodeAuthResultMessage,
  type AuthResultMessage,
} from '@daoyuan/auth/contracts';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import type { OAuthState } from './oauth-state';
import { popupDeliveryScript } from './popup-delivery';
import { safeJson } from './script-json';

/** Uncached response headers, including the deployment's CDN directives. */
type NoStoreHeaders = Readonly<Record<string, string>>;

type OAuthCallbackResult =
  | { ok: true; grant?: string }
  | { ok: false; error: 'cancelled' | 'failed' };

type CallbackView = {
  title: keyof typeof callbackMessages.en;
  description: keyof typeof callbackMessages.en;
  succeeded: boolean;
  showReturnAction?: boolean;
};

/*
 * The scripts below keep their empty catches deliberately; the page bytes are a
 * shipped response, so the reasons live here rather than in the scripts:
 * - storeResultScript: blocked storage leaves the returning page without a
 *   result, so it shows the signed-out state to retry from.
 * - renderCallbackPage, opener.focus(): focusing a cross-origin opener can be
 *   refused, and closing the page still returns the user to it.
 */
function storeResultScript(message: AuthResultMessage): string {
  return `
    try {
      window.sessionStorage.setItem(
        ${safeJson(AUTH_SESSION_STORAGE_RESULT_KEY)},
        JSON.stringify(${safeJson(encodeAuthResultMessage(message))}),
      );
    } catch {}
  `;
}

function renderCallbackPage(
  noStoreHeaders: NoStoreHeaders,
  view: CallbackView,
  script = '',
  status = view.succeeded ? 200 : 400,
): Response {
  if (view.showReturnAction) {
    script += `
      for (const button of document.querySelectorAll('button')) button.addEventListener('click', () => {
        try {
          if (window.opener && !window.opener.closed) window.opener.focus();
        } catch {}
        window.close();
        window.setTimeout(() => window.location.replace('/'), 150);
      });
    `;
  }
  const languageCopy = Object.fromEntries(SUPPORTED_LOCALES.map((locale) => [locale, {
    title: translate(callbackMessages, locale, view.title),
    language: translate(callbackMessages, locale, 'language'),
    english: translate(callbackMessages, locale, 'english'),
    chinese: translate(callbackMessages, locale, 'chinese'),
  }]));
  script += `
    const callbackCopy = ${safeJson(languageCopy)};
    const languageSelect = document.querySelector('select');
    function showCallbackLanguage(locale) {
      const copy = callbackCopy[locale];
      document.documentElement.lang = locale;
      document.title = copy.title;
      languageSelect.value = locale;
      document.querySelector('label span').textContent = copy.language;
      languageSelect.options[0].textContent = copy.english;
      languageSelect.options[1].textContent = copy.chinese;
      for (const panel of document.querySelectorAll('section')) panel.hidden = panel.lang !== locale;
    }
    let callbackLocale = 'en';
    try {
      if (window.opener && window.opener.document.documentElement.lang.split('-')[0] === 'zh') callbackLocale = 'zh';
    } catch {
      // Cross-origin and opener-free callbacks start in English and offer both languages.
    }
    showCallbackLanguage(callbackLocale);
    languageSelect.addEventListener('change', () => showCallbackLanguage(languageSelect.value));
  `;
  const panel = (locale: Locale) => `<section lang="${locale}"${locale === 'en' ? '' : ' hidden'}><h1>${translate(callbackMessages, locale, view.title)}</h1><p>${translate(callbackMessages, locale, view.description)}</p>${view.showReturnAction ? `<button type="button">${translate(callbackMessages, locale, 'returnAction')}</button>` : ''}</section>`;
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${translate(callbackMessages, 'en', view.title)}</title>
  <style>
    :root{color-scheme:dark;background:#171410;color:#f1e6cf;font-family:system-ui,sans-serif}
    body{min-height:100dvh;margin:0;display:grid;place-items:center;padding:1.5rem;box-sizing:border-box}
    main{max-width:28rem;text-align:center;padding:2rem;border:0.0625rem solid #6f5a35;border-radius:1rem;background:#211c16}
    h1{font-size:1.25rem;margin:0 0 .75rem}p{font-size:.9375rem;line-height:1.7;margin:0;color:#c7b99f}
    button{margin-top:1.25rem;padding:.65rem 1.1rem;border:0.0625rem solid #9d824d;border-radius:62.4375rem;background:#352b1c;color:inherit;font:inherit;cursor:pointer}
    button:focus-visible{outline:0.125rem solid #f1e6cf;outline-offset:.2rem}
    label{display:inline-flex;align-items:center;gap:.5rem;margin-top:1.25rem;font-size:.875rem}
    select{border:0.0625rem solid #9d824d;border-radius:0.625rem;background:#352b1c;color:inherit;font:inherit;padding:.4rem .5rem}
  </style>
</head>
<body>
  <main>${panel('en')}${panel('zh')}<label><span>${translate(callbackMessages, 'en', 'language')}</span><select><option value="en">${translate(callbackMessages, 'en', 'english')}</option><option value="zh">${translate(callbackMessages, 'en', 'chinese')}</option></select></label></main>
  <script>${script}</script>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      ...noStoreHeaders,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    },
  });
}

/** The OAuth start, callback and recovery pages, served with the deployment's no-store headers. */
export function createOAuthCallbackPages(noStoreHeaders: NoStoreHeaders) {
  /**
   * A result for a page that is still open elsewhere. The return click is also
   * the first-party interaction WebKit wants before that page may ask for
   * Storage Access.
   */
  function relayPage(result: OAuthCallbackResult, script = ''): Response {
    return renderCallbackPage(noStoreHeaders, {
      title: result.ok ? 'connected' : result.error,
      description: result.ok
        ? 'connectedReturn'
        : result.error === 'cancelled' ? 'cancelledReturn' : 'failedLater',
      succeeded: result.ok,
      showReturnAction: true,
    }, script);
  }

  function createOAuthCallbackResponse(
    config: DiscordOAuthRuntimeConfig,
    state: OAuthState,
    result: OAuthCallbackResult,
  ): Response {
    if (state.mode === 'dpop' || state.mode === 'external') return relayPage(result);
    const message: AuthResultMessage = {
      type: AUTH_POPUP_MESSAGE_TYPE,
      surface: state.surface,
      ...(state.requestId ? { requestId: state.requestId } : {}),
      ...result,
    };
    if (state.mode === 'popup') {
      return relayPage(result, popupDeliveryScript(config.authOrigin, message));
    }
    return renderCallbackPage(noStoreHeaders, {
      title: result.ok ? 'connected' : result.error,
      description: 'returning',
      succeeded: result.ok,
    }, `
      ${storeResultScript(message)}
      window.location.replace(${safeJson(state.returnTo)});
    `);
  }

  /**
   * A DPoP or external relay whose attempt store could neither confirm nor rule
   * out the stored success, so the polling page may never learn more.
   */
  function createOAuthUnconfirmedRelayResponse(): Response {
    return renderCallbackPage(noStoreHeaders, {
      title: 'unconfirmed',
      description: 'unconfirmedReturn',
      succeeded: false,
      showReturnAction: true,
    }, '', 503);
  }

  function createOAuthStartErrorResponse(status: 400 | 403 | 503): Response {
    return renderCallbackPage(noStoreHeaders, {
      title: 'startFailed',
      description: status === 503
        ? 'unavailable'
        : 'invalidRequest',
      succeeded: false,
      showReturnAction: true,
    }, '', status);
  }

  function createOAuthRecoveryResponse(): Response {
    return renderCallbackPage(noStoreHeaders, {
      title: 'failed',
      description: 'unverifiedState',
      succeeded: false,
      showReturnAction: true,
    }, storeResultScript({ type: AUTH_POPUP_MESSAGE_TYPE, ok: false, error: 'failed' }));
  }

  return Object.freeze({
    createOAuthCallbackResponse,
    createOAuthRecoveryResponse,
    createOAuthStartErrorResponse,
    createOAuthUnconfirmedRelayResponse,
  });
}
