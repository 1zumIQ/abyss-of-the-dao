---
feature: shared-markdown-presentation
status: in-progress
updated: 2026-08-25
branch: preview-cf
commits: b485eeea5fd6d9f134df63f4f1ca89d67ce39f7e..<head-sha>
---

# Shared Markdown Presentation

## Report

## [S1] Problem

Wiki character and Lore content, Workshop public README and entry content, and
Workshop README authoring preview currently use three independently assembled
`react-markdown` renderers. They disagree on heading semantics, GFM and soft-line
break behavior, element output, and typography. Workshop authoring therefore does
not faithfully preview the public result, while the two product surfaces do not
share one DaoYuan Markdown visual language. Their duplicated CSS and component
maps also allow future behavior and accessibility drift.

## [S2] Design

### [S2.1] One neutral rendering owner

Add an exact `@daoyuan/ui/markdown` entry that exclusively owns the shared
`react-markdown` runtime, GFM parsing, semantic heading map, root presentation
class, and component composition. Source headings map consistently to page-safe
levels (`h1` through `h5` become `h2` through `h6`; `h6` remains `h6`) on all
three surfaces. Consumers may provide non-heading element components and remark
plugins, but cannot replace the shared heading contract. Raw-HTML handling and
URL transformation remain explicit consumer inputs so trust decisions stay with
the owning surface.

The entry remains a precise leaf and is imported only by routes/components that
actually render Markdown. No app source is imported across delivery units, and
no broad UI barrel or generalized renderer registry is introduced.

### [S2.2] One brand typography owner

Add an exact `@daoyuan/ui/markdown.css` entry containing the complete neutral
DaoYuan Markdown presentation for headings, paragraphs, links, lists and task
lists, quotes, code, tables, rules, and images in both themes. Wiki and Workshop
load this stylesheet once from their existing global style composition and every
renderer uses the shared root class.

Delete the superseded Wiki base/reader Markdown typography, Workshop public
README typography, Workshop editor-preview element typography, and their retired
selectors instead of keeping aliases or cascade overrides. Context CSS may own
only surrounding layout, loading placeholders, and business-specific elements
such as Wiki term links or Workshop blocked-image notes.

### [S2.3] Surface-owned safety and business behavior

Workshop public rendering retains skipped raw HTML, external-link isolation,
published-image allowlisting, fragment IDs, and the public AST-node bound.
Workshop authoring retains authenticated draft-image resolution, blocked-image
feedback, and external-link isolation, while using the same final element map and
typography as public output. Draft and public image URLs may differ because their
asset lifecycles differ; the rendered semantics and layout do not.

Wiki retains soft-line breaks, character/Lore term resolution, client navigation
and intent prefetch, search/share highlighting, URL transformation, and Markdown
source-aware copying. It gains the common GFM and heading contract without moving
these Wiki behaviors into the neutral UI package.

### [S2.4] Dependency and regression boundaries

Move the browser `react-markdown` runtime dependency to its single shared owner
and remove direct declarations that become unused. Preserve the existing dynamic
Workshop public renderer boundary and the production gates that keep Markdown
out of non-rendering routes. Tests assert observable heading semantics, GFM
output, safety/business behavior, and the authoring/public/Wiki convergence; CSS
quality is verified by builds and visual inspection rather than exact-value unit
assertions.

## [S3] Out of Scope

- Do not change Markdown source data, Registry/API/persistence contracts, URLs,
  authentication, publication, or asset storage.
- Do not merge Wiki term/search/share behavior with Workshop, and do not weaken
  either surface's link, image, raw-HTML, or resource-limit policy.
- Do not create a cross-app route shell, plugin registry, compatibility alias,
  legacy selector, or second renderer implementation.
- Do not deploy, push, release, or mutate Preview/Production data.

## Tasks

- [x] T1: Establish shared observable rendering regressions — acceptance: focused tests require identical page-safe heading levels and common GFM output on Workshop authoring, Workshop public, and Wiki Markdown while retaining representative surface-owned behavior (covers: S2.1, S2.3, S2.4)
- [x] T2: Implement the neutral renderer and exact dependency boundary — acceptance: all three surfaces consume `@daoyuan/ui/markdown`, only that shared owner constructs `ReactMarkdown`, and existing route-level lazy/loading boundaries remain intact (covers: S2.1, S2.3, S2.4; depends: T1)
- [x] T3: Consolidate brand typography and remove historical presentation paths — acceptance: all three surfaces render under the shared root class and repository search finds no retired Markdown body/public README selectors or context-specific typography overrides (covers: S2.2; depends: T2)
- [x] T4: Verify behavior, architecture, builds, and representative visuals — acceptance: focused rendering tests, affected workspace tests/typechecks/lints, module boundaries, Cloudflare build, and representative Wiki/Workshop visual checks pass with no Markdown runtime regression on unrelated routes (covers: S2.1, S2.2, S2.3, S2.4; depends: T2, T3)
