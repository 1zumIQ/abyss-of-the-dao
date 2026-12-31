# ADR: Address Chinese pages at their own URL

> Status: Accepted.
>
> Date: 2026-11-30
>
> Related: [project structure](../architecture/project-structure.md),
> [Wiki Cloudflare runtime](../architecture/wiki-cloudflare-runtime.md)

## Context

Wiki and Workshop pages had one locale-hidden URL each. The locale came from
the saved `daoyuan.locale` cookie, then `Accept-Language`, then English, and an
explicit `/zh/...` URL saved the cookie and redirected (307) to the unprefixed
URL. Crawlers send neither a cookie nor `Accept-Language`: Googlebot requests
without `Accept-Language` and clears cookies between page loads, and Google
recommends a separate URL per language rather than cookie or browser-setting
adaptation ([locale-adaptive pages](https://developers.google.com/search/docs/specialty/international/locale-adaptive-pages),
[multi-regional sites](https://developers.google.com/search/docs/specialty/international/managing-multi-regional-sites)).
So only English was indexed, and every social link preview (Discord, X,
Telegram, Facebook, LINE and others, none of which documents sending a useful
`Accept-Language`) rendered the English card, whatever language the sharer read.

## Decision

1. English, the default, keeps the unprefixed URL and is the `x-default`.
   Chinese is addressed at `/zh/...` (`/workshop/zh/...` in Workshop).
2. An explicit locale document URL renders its locale as is: no redirect, no
   `Set-Cookie` and no `Vary: Cookie, Accept-Language`, so it is crawlable and
   caches by URL. Unprefixed URLs keep negotiating preference, then
   `Accept-Language`, then English. `/en/...` renders English and names the
   unprefixed URL as canonical. In-app Flight (RSC) requests negotiate the
   visitor's preference whatever the prefix: the router also fetches a page's
   internal rendered route (`/en/...`), and a refresh after a language change
   must render the new choice.
3. Top-level pages keep their address in the server-rendered locale: once a
   navigation has settled, the browser address becomes `/zh/...` for a
   Chinese page and unprefixed for an English one, through the
   router-integrated History API. The write waits for the document to load and
   go idle, so no Suspense boundary hydrates against a changed pathname, and
   pauses while a route modal projects its own address.
   A copied or natively shared address therefore previews in the sharer's
   language. Links carry the address of the rendered locale as well (amended
   2026-12-23): unprefixed links led a crawler, which has no preference, from
   every Chinese page to the English site, and left a reader without scripts
   there too. `PageLink` and `DocumentLink` in `@daoyuan/ui` add the prefix,
   so a link's author still writes the public path. Page redirects, search
   forms and navigations started from code carry it too (amended 2026-12-30),
   through `redirectInLocale`, `useLocalizedHref` and `usePageRouter`: resolved
   by preference, `/zh/applause/rankings` led a crawler to the English board.
   Embedded documents and route modals keep public, unprefixed addresses.
4. Arriving at an explicit locale URL with no saved preference adopts that
   locale client-side, so the next unprefixed link keeps the language the
   visitor was sent in. A saved preference is never overwritten by a link;
   only an explicit language choice writes it. The server never writes the
   cookie for an explicit URL, which keeps those responses storable. The page
   saves the preference as it hydrates, before its links prefetch, because
   those requests negotiate by it (amended 2026-12-30).
5. Every indexable page emits a self-referencing canonical, `hreflang`
   alternates for `en`, `zh` and `x-default`, and `og:locale` with
   `og:locale:alternate`. The sitemap lists both language URLs with their
   alternates.
6. Character share links carry the sharer's locale in their path and record,
   and the share card and its OG image render in that locale.

7. The address follows the language and never decides it in the browser
   (added 2026-12-30). A page shows the locale its latest render resolved, or
   the reader's newer choice until a render answers in it. Reading the address
   first made it a second source: choosing English at a `/zh/...` address
   showed Chinese again until a second attempt.

## Consequences

- Search engines can index Chinese pages, and link previews follow the
  sharer's language for any address they copy or share.
- The Response Store already keys on the resolved locale, so `/zh/x` and an
  unprefixed `/x` rendered in Chinese share one stored response.
- Embedded documents keep the address their host chose and do not adopt or
  rewrite a locale.
- WeChat renders custom cards only through the JS-SDK with a certified Official
  Account and ICP-filed domain; without them it shows the page title, which is
  now in the address's language.
