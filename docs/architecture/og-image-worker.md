# Social images

`apps/og-worker` answers every image a link preview shows, at `/api/og*` on the main
origin. A path route puts it ahead of Wiki's Custom Domain. It reads one public
subject from the App that owns it, draws a 1200×630 PNG with the renderer in
`@daoyuan/sharing/og`, and keeps nothing but finished images. It has no Registry
snapshot, Dataset index, database, session or page code; a G11 runtime test enforces that.

## URLs

`@daoyuan/sharing/domain` builds and parses these addresses for the pages that name an
image and the Worker that answers it. Pages add `lang=en` or `lang=zh`; without it the
image uses the sharer's stored language, then English.

| Image | Path |
| --- | --- |
| Site card | `/api/og/wiki`, `/api/og/workshop` |
| Workshop entry in the Wiki | `/api/og/wiki/workshop/characters/<entryId>`, `/api/og/wiki/workshop/lore/<entryId>` |
| Package, following its latest available release | `/api/og/workshop/packages/<packageId>` |
| Exact release, marked when withdrawn | `/api/og/workshop/packages/<packageId>/releases/<version>` |
| Builtin character | `/api/og?name=…&version=…`, with `portrait`, `message` or `fragment` |
| Stored share, or its expired card | `/api/og?share=<id>`, `/api/og?expired=1` |

Publisher, builtin Lore, ranking and fortune pages show their site's card.

## Reading and caching

Each request reads its subject afresh, once: a package or release from Workshop's public
Registry API over the `WORKSHOP` binding, a character or entry from Wiki's
`WikiSubjectBinding` point read, a share from Redis. A subject its owner does not show
answers 404. An owner that fails answers 500 with a failure ID; no index stands in for it.

Only then is the Cache API asked for a finished PNG, under a digest of the drawn facts,
the language and the Worker version. A hidden, withdrawn or expired subject therefore
disappears at once, no purge exists, and a new Worker version draws its own images.
Browsers and crawlers revalidate with an `ETag`.

A card draws its picture from the file's bytes and in the file's own proportions. The size
the owner states only chooses between the upright and the landscape layout, so a wrong one
can crop a picture or leave a margin but never stretch it. A picture that cannot be read
fails the image, which is then neither sent nor stored. Workshop covers are WebP and are
converted to JPEG first.

The serif font is bundled. Both sans weights load from `DAOYUAN_FONT_ORIGIN` once per
isolate. A failed font load fails that image and the next request tries again.
If the emoji provider returns an error page, the Worker still serves the rendered
card with `no-store` and no validator. It caches neither the failed emoji nor the
incomplete PNG, so the next render can recover.

## Personalized shares

`/share/<id>` in the Wiki lands characters and Workshop entries;
`/workshop/share/<id>` lands packages and releases. Each answers 404 for a share of the
other's subjects. A landing renders the owner's normal page with the message above it.
It is uncached, `noindex`, and absent from sitemaps.

Any visitor can copy a page's own address, which writes nothing. A message on a
Workshop page is created by `POST /workshop/api/shares`, which passes the ordinary access
gate, needs a signed-in session and counts against that user's site quota.

The boolean `workshop-personalized-shares` in the environment's Workshop Flagship
app controls new links for Workshop entries, packages and releases. Its default
variation is `off` (false). One unconditional rule serves `on` (true) when enabled.
If the flag is missing or unreadable, visitors can still copy the page address.

Both apps use the Wiki's uncached `HEAD /api/v1/workshop-shares/visibility`
for eligible controls. A 204 offers personalization. The browser shares the
result for up to a minute between mounts. Wiki and Workshop each check the
flag again at creation, so an older page cannot bypass it. Workshop Wiki
entries also require browsing to be enabled. Builtin character shares stay
v2 and never consult this flag. Existing links and OG images keep their
normal visibility and expiry rules.

## Deployment order

Wiki, Workshop and OG deploy independently, in any order. Each keeps reading what the
versions it can meet send: an older Wiki answers a card read with the whole document, and
an older Workshop overview without `thumbnail` draws a card without a cover.

Keep `workshop-personalized-shares` off in an environment until Wiki, Workshop and OG all
serve versions that read v3 shares, and a rollback version of each does too. An operator
then enables it without a build or cache purge. Check for a 204 on the visibility path.
Disabling returns it to 200 and stops new writes. Keep the readers for at least 30 days
after the last v3 write.

After a deployment that changes what a card draws, check one image of each row above, then
`If-None-Match`. No page needs a purge: each Worker version starts its own Response Store.

## Rollback

| Rolled back | Effect |
| --- | --- |
| OG Worker to an earlier version | None on stored data; that version draws its own images |
| Wiki before the `WikiSubjectBinding` point read | Wiki entry and character images answer 500 |
| Workshop with EC 4 overviews | Package and exact release cards draw without a cover |
| Wiki or Workshop before v3 | v2 character shares keep working. The earlier Wiki opens a v3 share as expired; the earlier Workshop has no share page |

The OG Worker is the only renderer. Roll it back to its previous version rather than
removing its route: without the route, `/api/og*` reaches Wiki, which answers 404.
