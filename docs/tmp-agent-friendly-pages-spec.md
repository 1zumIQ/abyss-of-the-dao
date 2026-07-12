# Temporary Spec: Agent-Friendly Detail Pages

Status: locked for implementation
Date: 2026-07-12

This temporary spec is the implementation source of truth for making character and lore detail pages agent-friendly. If implementation details conflict with this document, update the spec first or stop for product clarification.

## References

- Vercel content negotiation article: https://vercel.com/blog/making-agent-friendly-pages-with-content-negotiation
- Next.js local docs already checked for rewrites, Route Handlers, and `generateStaticParams` under `node_modules/next/dist/docs/`.
- MDN content negotiation and `Vary`: https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Content_negotiation
- Google canonicalization guidance: https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls
- llms.txt proposal: https://llmstxt.org/
- YAML library docs: https://eemeli.org/yaml/

## Goal

When enabled, serve clean Markdown representations of existing standalone detail pages to agents while preserving the existing HTML experience for humans.

The public detail URLs remain canonical:

- `/{version}/characters/{name}`
- `/{version}/lore/{category}/{entry}`

Browsers get HTML. When the feature is enabled, agents that send `Accept: text/markdown` get Markdown from the same URL via content negotiation.

## Build-Time Availability Switch

`DAOYUAN_ENABLE_AGENT_FRIENDLY` controls the whole agent-friendly surface at build time.

- Accepted values are exactly lowercase `true` and `false`.
- An unset value defaults to `true`, preserving the current public behavior.
- Any other value, including an empty value, is invalid. The build preflight must fail before `build:data` and `build:script` run.
- The build policy must have one reusable implementation shared by `next.config.mjs`, the build preflight, and server-side route/page code. Do not scatter raw `process.env` comparisons across route files.
- Vercel Preview deployments should explicitly set the value to `false`; Production deployments should explicitly set it to `true`. Do not commit deployment-specific values or change remote Vercel configuration as part of this source change.

When the value is `false`:

- do not register the two `Accept: text/markdown` rewrites;
- do not generate Markdown detail static params or Markdown payload artifacts;
- direct `/md/...`, hidden `/md/negotiated/...`, `/sitemap.md`, and `/llms.txt` return `404`;
- public character and lore URLs, including requests with `Accept: text/markdown`, serve their normal HTML representation;
- character and lore metadata omit the Markdown alternate link.

The narrow Vercel `Vary: Accept` transforms remain in `vercel.json` in both states. `vercel.json` is declarative deployment configuration and making those transforms environment-dependent would require generated configuration. The retained header is harmless when no Markdown variant exists and must not be treated as evidence that the agent-friendly surface is enabled.

## Non-Goals

- Do not add Markdown output for lore index pages or lore category pages in v1.
- Do not change modal route behavior, share behavior, changelog behavior, or Gallery behavior.
- Do not add lore share, lore favorite, lore OG, or lore short-link behavior.
- Do not add `/llms-full.txt` in v1.
- Do not make `/md/...` a canonical product URL.
- Do not list `/md/...` URLs in XML sitemap or Markdown sitemap.

## URL And Content Negotiation Contract

When `DAOYUAN_ENABLE_AGENT_FRIENDLY=true`, add two precise `beforeFiles` rewrites in `next.config.mjs`, gated by an `Accept` header that contains `text/markdown` case-insensitively:

- `/:version/characters/:name` -> `/md/negotiated/:version/characters/:name`
- `/:version/lore/:category/:entry` -> `/md/negotiated/:version/lore/:category/:entry`

Only `text/markdown` triggers Markdown. `Accept: */*`, `Accept: text/html`, and `Accept: application/markdown` do not trigger Markdown.

Do not pass a private query flag and do not read request URL/search params to distinguish negotiated and direct access. The rewrite destination path encodes the access mode instead:

- `/md/negotiated/...` is the hidden content-negotiation target for public canonical URLs.
- `/md/...` is the direct debug/compatibility Markdown URL.

This keeps Route Handlers eligible for static rendering while still allowing different redirect targets and `Vary` behavior for negotiated versus direct access.

Direct `/md/...` URLs are allowed for debugging and compatibility:

- `/md/{version}/characters/{name}`
- `/md/{version}/lore/{category}/{entry}`

Direct canonical `/md/...` URLs return Markdown, but they are not canonical and are not linked from discovery files except as HTML alternate targets. The `/md/negotiated/...` routes are internal rewrite targets and must not be linked from HTML metadata, XML sitemap, Markdown sitemap, or `llms.txt`.

## Route Handler Contract

When enabled, add static Route Handlers for direct Markdown access:

- `src/app/md/[version]/characters/[name]/route.ts`
- `src/app/md/[version]/lore/[category]/[entry]/route.ts`

Add matching static Route Handlers for negotiated public-URL access:

- `src/app/md/negotiated/[version]/characters/[name]/route.ts`
- `src/app/md/negotiated/[version]/lore/[category]/[entry]/route.ts`

All four route handlers must:

- export `dynamic = 'force-static'`
- export `generateStaticParams()`
- reuse `getAllCharacterRouteParams()` or `getAllLoreEntryRouteParams()`
- avoid reading cookies, request headers, request URL/search params, or runtime-only state for content generation
- call existing server data helpers for route resolution
- call `notFound()` for invalid versions or missing/non-canonical lore routes
- return `Content-Type: text/markdown; charset=utf-8`
- return `X-Content-Type-Options: nosniff`
- return `Link: <absolute canonical URL>; rel="canonical"`

Before route resolution, all four route handlers must consult the shared availability policy and return `404` when the feature is disabled. Their `generateStaticParams()` functions must return an empty list while disabled, without loading route data.

Negotiated handlers under `/md/negotiated/...` must include `Vary: Accept` because the visible public URL varies by `Accept`. Direct `/md/...` handlers may omit `Vary: Accept`.

Character alias behavior must preserve existing canonical semantics:

- `/{version}/characters/{alias}` with `Accept: text/markdown` rewrites to `/md/negotiated/...` and redirects to `/{version}/characters/{canonicalName}`.
- `/md/{version}/characters/{alias}` redirects to `/md/{version}/characters/{canonicalName}`.
- `/md/negotiated/{version}/characters/{alias}` redirects to `/{version}/characters/{canonicalName}`.
- The redirect implementation should use Next `redirect()` to match the existing HTML detail behavior.

Lore category and entry slugs remain strict:

- non-canonical category/entry slugs return not found
- invalid versions return not found
- no smart lore redirect is added

## Headers, Canonicalization, And Robots

Markdown responses use HTTP `Link` canonical headers pointing to the absolute public canonical URL. Do not use `X-Robots-Tag: noindex` for `/md/...`, because canonicalization is the intended duplicate handling mechanism.

Implementation note: Next/Vercel may overwrite `Vary` values declared through `next.config.mjs` or `src/proxy.ts` on HTML page responses. Use narrow Vercel response-header transforms in `vercel.json` for the two public detail URL shapes to append `Vary: Accept` to the final response. Keep the transforms narrow and do not run them for `/md/...`, `/api/...`, static assets, lore index/category pages, modal URLs, share URLs, or changelog URLs.

`robots.txt` remains focused on search crawler rules:

- keep XML sitemap in `robots.txt`
- do not add `/sitemap.md` to `robots.txt`
- do not disallow `/md/`

XML sitemap remains canonical-public-URL only.

## HTML Metadata Contract

When enabled, character and lore detail HTML pages must expose a Markdown alternate link for agents:

```html
<link rel="alternate" type="text/markdown" href="https://example.com/md/v52/characters/%E5%90%8D%E5%AD%97" />
```

Use absolute URLs built from `resolveMetadataBaseUrl()`.

Prefer Next Metadata API `alternates.types` if the local Next 16 type surface supports it and it emits the right tag. If it does not, use the smallest server-side head fallback. Do not add a client component for this.

HTML canonical metadata remains the normal public detail URL, not `/md/...`.

## Markdown Generation Ownership

Add `src/server/agent-markdown.ts` as the core implementation module.

This module owns:

- character Markdown rendering
- lore Markdown rendering
- Markdown sitemap rendering
- frontmatter serialization
- automatic canonical link insertion
- reusable response/header helpers if useful

Route handlers should stay thin: resolve params, enforce canonical/not-found behavior, call the renderer, and return a `Response`.

Character Markdown requires same-version lore term links in addition to character navigation links. The character Markdown route handlers must load or receive a lore link index for the current version, preferably through a small server helper that reads the generated lore index and returns `{ id, category, title, keys }` records. Do not duplicate lore term extraction logic inside the renderer or route handler.

## Dependencies

Add explicit production dependencies:

- `yaml`
- `remark-parse`
- `remark-stringify`

Use existing production dependencies where possible:

- `unified`
- `unist-util-visit`

Do not rely on transitive Markdown parser/stringifier dependencies.

## YAML Frontmatter Contract

Use the `yaml` package, not a handwritten YAML serializer.

Use YAML 1.2/core schema and stable block output. The intended options are:

```ts
stringify(frontmatter, {
  version: '1.2',
  schema: 'core',
  collectionStyle: 'block',
  defaultStringType: 'QUOTE_DOUBLE',
  doubleQuotedAsJSON: true,
  singleQuote: false,
  blockQuote: false,
  lineWidth: 0,
  aliasDuplicateObjects: false,
  directives: false,
});
```

Wrap the YAML output with frontmatter delimiters manually:

```md
---
type: "character"
version: "v52"
---
```

No anchors, aliases, folded block scalars, or custom YAML tags should appear in generated frontmatter.

All empty or missing fields are omitted. Explicit dataset values such as `"unknown"` in code or Chinese `"unknown/unknown world"` equivalents are preserved when they are real data values. The Chinese dataset value `"未知"` is a valid value and must not be treated as empty.

## Character Frontmatter Contract

Character frontmatter is stable and concise:

```yaml
type: "character"
language: "zh-CN"
version: "v52"
versionLabel: "5.2"
title: "<character name>"
canonical: "https://example.com/v52/characters/%E5%90%8D%E5%AD%97"
aliases:
  - "<alias>"
gender: "<gender>"
world: "<world>"
realm: "<realm>"
realmTier: "<realm tier>"
affiliations:
  - "<affiliation>"
identity: "<identity>"
position: "<position>"
portrait: "https://..."
femalePortrait: "https://..."
```

Field rules:

- `canonical` is an absolute encoded canonical URL.
- Include `aliases` only when non-empty.
- Always use the `affiliations` frontmatter field as a string array.
- Build `affiliations` from structured `character.affiliations` when available; otherwise derive it from legacy `character.affiliation` using the existing `characterAffiliations(character)` helper. Omit the field only when the resulting array is empty.
- Do not output a separate singular `affiliation` frontmatter field.
- Include `portrait` from the default/main portrait asset.
- Include `femalePortrait` only when `hasFemalePortraitVariant(character)` is true and the female asset has a non-empty image URL.
- Do not include `id`, `enabled`, `sourceComment`, `description`, `appearance`, `personality`, `ability`, or `deeds` in frontmatter.
- Do not include thumbnails or OG image fields.
- Do not insert images into the Markdown body.

## Lore Frontmatter Contract

Lore frontmatter is stable and concise:

```yaml
type: "lore"
language: "zh-CN"
version: "v52"
versionLabel: "5.2"
title: "<entry title>"
canonical: "https://example.com/v52/lore/%E5%88%86%E7%B1%BB/10-%E8%AF%8D%E6%9D%A1"
category: "<category>"
keys:
  - "<key>"
```

Field rules:

- `canonical` is an absolute encoded canonical URL.
- Include `keys` only when non-empty.
- Do not include `entryId`.
- Do not include `enabled` or `sourceComment`.
- Do not include previous/next navigation.
- Lore has no image fields in v1.

## Markdown Body Contract

Character Markdown body shape:

```md
# <character name>

## Metadata

- Version: 5.2 (`v52`)
- Canonical: https://example.com/v52/characters/%E5%90%8D%E5%AD%97
- Aliases: ...
- Gender: ...
- World: ...
- Realm: ...
- Realm tier: ...
- Affiliations: ...
- Identity: ...
- Position: ...
- Portrait: https://...
- Female portrait: https://...

## Profile

<linked character rawText>
```

Lore Markdown body shape:

```md
# <entry title>

## Metadata

- Version: 5.2 (`v52`)
- Canonical: https://example.com/v52/lore/%E5%88%86%E7%B1%BB/10-%E8%AF%8D%E6%9D%A1
- Category: ...
- Keys: ...

## Entry

<linked lore rawText>
```

Metadata bullets follow the same empty-field omission rules as frontmatter.

## URL Rules Inside Markdown

All agent-facing Markdown links and canonical values are absolute encoded URLs:

- detail Markdown frontmatter `canonical`
- detail Markdown metadata `Canonical`
- automatic body links
- `/sitemap.md` links
- `/llms.txt` links

Generate URLs from existing route helpers where possible, then combine with `resolveMetadataBaseUrl()`.

Visible link text and headings remain in the source language.

## Automatic Link Generation

Automatic links are added to the Markdown body with a server-side Markdown AST transform.

Rules:

- Use Markdown parsing/stringifying, not direct whole-string replacement.
- Visit text nodes only.
- Skip existing `link` nodes.
- Skip `inlineCode` and `code`.
- Match terms longest-first.
- Character terms have priority over lore terms when a term could resolve to both.
- Current page self terms are excluded.
- Every occurrence may be linked; do not limit each target to only the first occurrence.
- Link targets are absolute encoded canonical URLs.
- Existing author-provided Markdown links are preserved and not rewritten.

Character detail Markdown should link:

- other characters by name and alias
- lore entries by title and key

Lore detail Markdown should link:

- characters by name and alias
- other lore entries by title and key

The formatter may make semantically equivalent Markdown changes such as line wrapping, indentation normalization, and blank-line normalization. Tests should assert the semantic contract, not full rawText byte-for-byte identity.

## Markdown Sitemap Contract

Add:

- `src/app/sitemap.md/route.ts`

The route must:

- be static (`dynamic = 'force-static'`)
- return `Content-Type: text/markdown; charset=utf-8`
- return `X-Content-Type-Options: nosniff`
- avoid reading request runtime state

When enabled, the Markdown sitemap lists only canonical public detail URLs, never `/md/...`. When disabled, the route returns `404` and must not render or emit the Markdown sitemap payload.

Ordering:

- versions newest to oldest, using the same order as the version selector (`v52`, `v51`, `v50`, `v49`)
- within each version: Characters first, Lore second
- lore grouped by category

Links are absolute encoded URLs with human-readable titles.

Example shape:

```md
# Daoyuan Markdown Sitemap

## v52

### Characters

- [<character name>](https://example.com/v52/characters/%E5%90%8D%E5%AD%97)

### Lore

#### <category>

- [<entry title>](https://example.com/v52/lore/%E5%88%86%E7%B1%BB/10-%E8%AF%8D%E6%9D%A1)
```

Do not add `/sitemap.md` to `robots.txt` as a `Sitemap:` directive.

## llms.txt Contract

Add:

- `src/app/llms.txt/route.ts`

The route must:

- be static (`dynamic = 'force-static'`)
- return `Content-Type: text/plain; charset=utf-8`
- return `X-Content-Type-Options: nosniff`
- use Markdown structure as proposed by llms.txt
- include an H1 site title
- include a short blockquote summary
- include H2 file-list sections
- use Markdown links with descriptions
- use absolute URLs from `resolveMetadataBaseUrl()`
- link to `/sitemap.md`
- link to `/sitemap.xml`
- explain that detail pages support `Accept: text/markdown`
- not list every character or lore entry directly

Do not add `/llms-full.txt` in v1. When disabled, `/llms.txt` returns `404` and must not render or emit the `llms.txt` payload.

## Implementation Plan

1. Add production dependencies: `yaml`, `remark-parse`, and `remark-stringify`.
2. Implement `src/server/agent-markdown.ts`.
3. Add direct `/md` and hidden `/md/negotiated` character/lore Route Handlers with `dynamic = 'force-static'` and static params.
4. Add precise `Accept: text/markdown` rewrites in `next.config.mjs` and final detail `Vary: Accept` response-header transforms in `vercel.json`.
5. Add HTML Markdown alternate metadata for character and lore detail pages.
6. Add `/sitemap.md`.
7. Add `/llms.txt`.
8. Add the build-time availability policy, preflight validation, and tests covering both feature states.

## Verification Targets

At minimum, implementation should cover:

- `src/server/agent-markdown.test.ts`
  - character frontmatter fields
  - absolute canonical URLs
  - portrait and female portrait rules
  - lore frontmatter without `entryId`
  - automatic absolute canonical links
  - skipping existing links and code
  - empty-field omission and preservation of explicit unknown values
- `/md` route handler tests
  - canonical character Markdown response
  - canonical lore Markdown response
  - direct `/md` character alias redirects to direct `/md` canonical URL
  - negotiated `/md/negotiated` character alias redirects to public canonical URL
  - lore non-canonical/not-found cases
  - `Content-Type`, `Link`, `Vary` where applicable, and `X-Content-Type-Options`
- metadata/page tests
  - character detail exposes absolute Markdown alternate
  - lore detail exposes absolute Markdown alternate
  - normal canonical URLs remain unchanged
- config/sitemap/llms tests
  - `next.config.mjs` has only the two precise `Accept: text/markdown` rewrites for v1, and they target `/md/negotiated/...`
  - negotiated Markdown responses include `Vary: Accept`
  - direct `/md` Markdown responses may omit `Vary: Accept`
  - `/sitemap.md` returns static Markdown with absolute encoded canonical links
  - `/llms.txt` returns static text with concise Markdown structure and absolute described links
  - `robots.txt` still declares only XML sitemap and does not disallow `/md/`
- availability-switch tests
  - missing and `true` enable the feature; `false` disables it; every other value fails validation
  - disabled detail handlers short-circuit to `404` and their static-param functions return empty lists without loading route data
  - disabled discovery routes return `404`; enabled discovery routes retain their current output
  - disabled character and lore metadata omit the Markdown alternate while canonical and HTML metadata stay unchanged
  - disabled `next.config.mjs` exposes no Markdown negotiation rewrites; enabled configuration retains the two precise rewrites
  - the package build invokes the availability preflight before data and script builds

Full repo verification should include the normal project gates after implementation:

- `pnpm test --runInBand`
- `pnpm exec tsc -b --pretty false`
- `pnpm lint`
- `pnpm build`

Additionally, run a disabled build with `DAOYUAN_ENABLE_AGENT_FRIENDLY=false` and assert that no Markdown `.body` or `.meta` payloads are emitted. Do not make elapsed build time a pass/fail criterion: cache state and generated-data size make it non-deterministic.

Use browser or curl smoke checks against local preview for both feature states. When enabled, verify:

- HTML without `Accept: text/markdown`
- Markdown with `Accept: text/markdown`
- direct `/md/...`
- `/sitemap.md`
- `/llms.txt`

When disabled, verify normal HTML for canonical detail URLs even with `Accept: text/markdown`, and `404` for direct Markdown and discovery URLs.

## Open Decisions

None.
