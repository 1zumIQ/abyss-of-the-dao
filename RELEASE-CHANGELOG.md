# Public release notes

Website: [daoyuan.mayuworld.com](https://daoyuan.mayuworld.com).
These notes describe user-visible releases; current implementation and deployment
contracts belong to architecture specifications and operational runbooks.

## Production update — December 14, 2026

Update the Workshop plugin in Tavern before installing larger releases. Older
versions may reject them. If the Workshop editor is open, save your draft and
refresh the page to load the new limits.

- **Workshop capacity.** Each release can reference up to 1,024 images,
  including the cover. Distinct images can total up to 1 GiB after WebP
  conversion. Each Worldbook entry, Regex or script can use up to 6 MiB,
  including its settings and JSON encoding.
  [Content limits](https://github.com/1zumIQ/abyss-of-the-dao/pull/1122).
- **Private storage.** The final allowance is 512 MiB per author, including
  unpublished images, Regex, scripts and pending upload reservations. Existing
  assets are retained. If you are over the limit, free enough space for the
  next upload before starting it.
  [Storage adjustment](https://github.com/1zumIQ/abyss-of-the-dao/pull/1171).
- **Tavern installation.** Workshop avoids repeatedly selecting the character
  while installing Regex and scripts. After a verified Regex change, it waits
  for the chat to finish saving before refreshing the list. This prevents
  reordering an outdated list from dropping newly installed Regex. If Tavern
  Helper fails to load a saved script, apply the package again to retry loading
  it without reinstalling.
- **Character Creator 1.1.3.** Long titles wrap on narrow screens so the Undo
  button remains accessible.
  [Get Character Creator 1.1.3](https://daoyuan.mayuworld.com/workshop/packages/mod%3Apub_v1_aeedc0cffcda71d0619f761d2860ad6b.opening/releases/1.1.3).
- **Wiki and sign-in.** Portrait navigation keeps four-digit labels visible.
  The Wiki can reuse unchanged optimized images across deployments. If a
  temporary network error interrupts the initial session check, returning to
  the tab retries it.
  [December 14 release](https://github.com/1zumIQ/abyss-of-the-dao/pull/1170).

## Production update — December 12, 2026

- **Character Creator 1.1.2.** Double-clicking Start no longer triggers Stop.
  If a model reports an error during streaming, the Creator keeps your settings
  for a retry without saving a partial first turn. If another window has already
  saved a new first turn, the Creator prompts you to refresh before overwriting it.
  [Get Character Creator 1.1.2](https://daoyuan.mayuworld.com/workshop/packages/mod%3Apub_v1_aeedc0cffcda71d0619f761d2860ad6b.opening/releases/1.1.2).
- **Workshop storage.** The private allowance increased from 128 MiB to
  512 MiB. Published Regex and scripts no longer count toward private storage.
  Images from a rejected submission are now released from the author's quota
  when the revised package is published.
- **Tavern and Wiki.** Workshop reduces false conflicts on unchanged Worldbook
  entries and checks for pending character saves before writing. If the Wiki
  search index fails to load, the next search retries without a page refresh.
  [December 12 release](https://github.com/1zumIQ/abyss-of-the-dao/pull/1081).

## Production update — December 5, 2026

- **DaoYuan 5.6.** The Wiki now opens version 5.6 by default. The character
  catalog, Tavern Term Widget and Character Creator opening data now include
  the 5.6 card.
  [DaoYuan 5.6 support](https://github.com/1zumIQ/abyss-of-the-dao/pull/858).
- **Character Creator 1.1.1 and Workshop.** This release improves draft
  handling and keyboard navigation in the Creator, adds image previews to
  polls and improves sign-in recovery in Workshop.
  [Get Character Creator 1.1.1](https://daoyuan.mayuworld.com/workshop/packages/mod%3Apub_v1_aeedc0cffcda71d0619f761d2860ad6b.opening/releases/1.1.1),
  [December 5 release](https://github.com/1zumIQ/abyss-of-the-dao/pull/871).

## Production update — December 3, 2026

- **Character Creator 1.1.0.** The opening editor brings fortunes, techniques
  and companions into a consistent layout and makes large fortune lists easier
  to browse. Recovering an interrupted opening now shows its progress and offers
  Stop while generation is cancellable. The update also fixes first-turn
  generation with affected non-streaming models and preserves the Creator
  panel in TauriTavern.
  [Opening recovery](https://github.com/1zumIQ/abyss-of-the-dao/pull/799),
  [editor redesign](https://github.com/1zumIQ/abyss-of-the-dao/pull/800).
- **Tavern and Workshop.** Restoring a chat stays responsive when the Wiki or
  Workshop is unreachable. The Creator loads its online preset directory when
  requested, and cold-start Applause preserves the first gesture. Workshop
  detects conflicting managed Worldbook IDs before writing and keeps ownership
  of an admitted save even if the Helper runner closes.
  [Tavern startup](https://github.com/1zumIQ/abyss-of-the-dao/pull/792),
  [Worldbook saves](https://github.com/1zumIQ/abyss-of-the-dao/pull/798).
- **Chinese pages and sharing.** Wiki and Workshop have dedicated Chinese
  addresses that search engines can index. Shared character links and their
  previews follow the sharer's language.
  [Locale URLs](https://github.com/1zumIQ/abyss-of-the-dao/pull/765).
- **Publication and rankings.** Workshop reads less data during publication and
  review, and Wiki refreshes use the affected catalog scope. The runtime update
  improves cache refresh recovery, login retries, download counts and Applause
  rankings.
  [Publication and caching](https://github.com/1zumIQ/abyss-of-the-dao/pull/766),
  [service fixes](https://github.com/1zumIQ/abyss-of-the-dao/pull/791),
  [runtime upgrade](https://github.com/1zumIQ/abyss-of-the-dao/pull/793).

## V5.4-0917

Updated v5.4 character portraits, including Yaoxi, Liweixi and Yefenyuan.
Tanhongyu's replaced portrait remains available as a historical image.

## V5.4-0915

Header search from character/lore/trait/change pages now navigates within the
site rather than reloading the full page, preserving Tavern embed sessions.
Collapsible Gallery/lore/trait sidebars respond to repeated changes and adjust
cards smoothly. Loading surfaces align with final page layout; desktop lore
modal actions now share one row with Workshop while mobile keeps summary actions.

## V5.4-0913

Character search supports default summary scope and an optional body scope,
retaining names, aliases, keywords and pinyin. Desktop headers hide on downward
scroll and return on upward scroll, staying available during search/menu use.
Mobile separates Workshop from the four local catalog sections. Shared fonts,
spacing/focus states, Gallery scroll preservation and navigation visibility improve.
Workshop character/lore and Wiki applause embeds explicitly permit TauriTavern
hosts; the independent status badge is outside this change.

## V5.4-0912

Worldbook-only character changes now appear in the changelog with a concise
setting-update label, alongside existing field comparisons. Responsive change
cards and shared Wiki/Workshop image/summary layout improve. Long titles,
summaries and short viewports remain readable; content gestures avoid repeated
layout jumps. Discord/Safari/embed authorization, retry, diagnostic-stage messages
and expandable form help improve.

## V5.4-0909

Full v5.4 card support adds 21 characters for 197 total and updates character,
Worldbook and portrait data. Default browsing moves to v5.4 with historical
versions still available. Recognition handles renamed entries, realms and image
URLs. Theme-based portrait preferences, scrolling image changes, multi-keyword
search, installed-MOD highlighting/source attribution and AI reference access improve.

## V5.3-0828

Desktop hover and mobile touch portrait previews, long vertical image selectors
and stable transitions improve. Image settings add opt-in NAI portraits; v5.3
portrait/lore-image data refreshes. Multi-keyword search, exact-title precedence,
collapsible widescreen filters, route/scroll/modal context, image prefetch,
recoverable stale modal resources and share metadata improve. Login uses shared
current terms confirmation across Wiki and Workshop.

## V5.3-0807

Dedicated rankings support weekly/monthly/yearly periods with historical views,
podium and period selection. Initial featured rankings render sooner. Light-theme
coverage includes Wiki/widgets/modals/filters/content/rankings and follows host
themes. Discord authorization and embedded browser returns improve. Term wrapping,
indentation, portrait prefetch, deep links, modal state and search highlights are repaired.

## V5.3-0728

Added v5.3 card support, special portraits and same-theme image groups with mobile
swiping. Character/lore/trait data loads on demand; long-list scrolling, loading,
retry states, sort/scroll behavior and narrow layouts improve.

## V5.2-0726

Gallery adds traditional/random/weekly-popularity ordering. Mobile navigation,
search/menu and scrolling improve. Widget loading handles hidden pages, duplicate
runs and older WebViews. TauriTavern can complete Discord in the system browser
and return to the original Tavern embed.

## V5.2-0721

Discord-authenticated applause keeps public browsing/rankings anonymous. Short
and continuous presses show remaining account/character daily allowance, resetting
at Asia/Shanghai midnight; server ranking propagation narrows to about 15 seconds.
Character embeds reuse login/applause. Safari/WebKit/WebView, index retries,
touch/duplicate-load/update behavior and mobile modal details improve.

Logout propagation depends on browser third-party cookie/Storage Access policy;
Tauri embeds have no logout control. A partition that cannot receive the logout
continues until expiry. Current auth/quota specifications own exact semantics.

## V5.2-0712

Added applause sorting and weekly featured ordering. Widget styling, performance,
term priority, duplicate-term links and special-character routes improve.

## V5.2-0707

Added literal term highlighting in Tavern replies, compact previews and Wiki
iframe details without modifying model context. Lore search/raw copy and rendering
improve. Compatibility with arbitrary third-party presentation scripts is not guaranteed.

## V5.2

Moved to the independent canonical domain, added full Worldbook browsing and
card-version changelog, refreshed portraits/character settings and adopted an
independent image CDN. Historical `daoyuan.vercel.app` domain handling follows
current routing configuration.

## Widget installation and update

Create a script in Tavern Helper and load:

```javascript
await import('https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/daoyuan-term-widget.min.js');
```

Existing users retain that snippet. Refresh Wiki/Workshop and refresh Tavern or
reload its scripts after an update. Finish any MOD installation/application before
refreshing, closing Workshop or switching characters. If an incompatible host
presentation blocks Tavern interaction, refresh and disable the widget script.
Original game data controls Worldbook rendering; content errors require data fixes.
Access restrictions at the site's edge can produce HTTP 403 or iframe load failure;
check the actual environment rather than treating every failure as widget loading.
