# Temporary Spec: Term Resolution And Shared Popover

Status: locked for implementation
Date: 2026-07-08

This temporary spec is the implementation source of truth for unifying Daoyuan term matching, duplicate-term resolution, and the reusable term popover across the agent Markdown surface, the main site Markdown renderer, and the Tavern/widget runtime. If implementation details conflict with this document, update the spec first or stop for product clarification.

## Goal

Provide one durable term-resolution rule and one reusable popover UI primitive so term links behave consistently across:

- agent Markdown output (`/md/...` and negotiated Markdown)
- main-site markdown in standalone detail pages and modal/embed detail pages
- the external Tavern term widget

This is a structural refactor, not a local patch. The design should keep the core logic small, typed, reusable, and free of UI/runtime coupling.

## Non-Goals

- Do not add multi-choice UI to pure Markdown output.
- Do not make `/md/...` emit special disambiguation protocols, multiple links for one term, or client-only metadata.
- Do not make the shared popover know about Next.js routing, widget registries, or iframe modal creation.
- Do not force main-site routes to load full character/lore records only to show summaries in the popover.
- Do not commit generated `public/scripts/**/latest` widget bundles.

## Shared Term Resolution

Add `src/domain/term-resolution.ts` as the neutral business-logic home for term candidate resolution and term matching.

The shared module owns:

- candidate normalization
- duplicate record handling where appropriate
- same-term candidate ordering
- longest non-overlapping text matching
- returning accepted text spans with `primary` and `alternatives`

It must not import React, Next.js, widget runtime code, DOM APIs, or server-only modules.

### Candidate Shape

Use a lightweight candidate shape that all consumers can provide:

```ts
type TermResolutionKind = 'character' | 'lore';

type TermResolutionCandidate = {
  id: string;
  kind: TermResolutionKind;
  title: string;
  terms: readonly string[];
  href: string;
  priority?: number;
  category?: string;
  summary?: string;
  embedHref?: string;
};
```

`summary` and `embedHref` are optional. The widget can provide both. Main-site adapters may provide only link metadata. The popover must still be useful with only `title`, `kind`, `href`, and optional `category`.

### Primary Candidate Ordering

For the same matched term, choose the primary candidate by this stable ordering:

1. candidate title exactly equals the matched term
2. lower numeric `priority`
3. `character` before `lore`
4. stable `id` ordering

Default priorities should preserve the current intent:

- character: `10`
- lore: `20`

This replaces the old Markdown behavior where characters could unconditionally override lore. Character only wins after title-match and priority fail to distinguish the candidates.

### Longest Match Semantics

The shared matcher must preserve the current widget behavior: choose the longest non-overlapping text span first, then resolve candidates for that accepted span.

When text is `境界体系`, and both `境界体系` and `境界` exist as terms, the accepted span is `境界体系`. The alternatives shown for that match are only candidates whose term is exactly `境界体系`; shorter terms that were overlapped by the accepted span are not shown as alternatives.

## Consumer Contracts

### Agent Markdown

`src/server/agent-markdown.ts` should use the shared resolver/matcher for automatic links.

Pure Markdown output emits only the primary link:

- no popover
- no special protocol
- no multiple adjacent links for one matched term
- no disambiguation metadata

The output remains clean absolute Markdown links for agents.

### Main Site Markdown

`src/components/MarkdownSection.tsx` and `src/components/markdownTermLinks.ts` should use the shared matcher instead of independently flattening term maps before render.

Single-candidate terms keep the current behavior:

- modal/embed detail pages use existing modal navigation callbacks and intent prefetch callbacks
- standalone detail pages keep `termLinkNavigation="document"` behavior
- ordinary `IntentPrefetchLink` behavior remains for non-ambiguous client links

Multi-candidate terms:

- render with the primary candidate's visual treatment (`c-character-link` or `c-lore-link`)
- click opens the shared `<dao-term-popover>`
- clicking an alternative inside the popover changes the primary card in place
- switching alternatives does not navigate and does not change browser history
- activating the popover's main action delegates to the host adapter

Standalone detail pages must use document navigation for the popover main action. Modal/embed detail pages must use the existing linked modal navigation path so markdown-link history remains intact.

### Tavern Widget

`src/widget/term-matcher.ts` should become a thin adapter over the shared resolver/matcher.

The widget still scans host-page text, inserts `dao-term` elements, and opens a popover from host-page terms. Its popover data should come from the shared resolved match so the same primary/alternative ordering is used as the main site and Markdown renderer.

Widget main action behavior remains widget-owned: activating the popover's main action opens the corresponding `dao-modal-frame` with the selected record's safe embed URL.

## Shared Popover UI

Move the popover out of the widget runtime into `src/components/` as a shared UI primitive.

Recommended files:

- `src/components/term-popover-element.ts`
- `src/components/TermPopoverHost.tsx`

`term-popover-element.ts` defines the Web Component. It must not depend on React, Next.js, widget registries, or iframe modal code.

`TermPopoverHost.tsx` is the React adapter for the main site. It creates/configures the element, listens to events, and maps events to the appropriate navigation behavior.

The widget runtime imports/registers the same element and maps events to widget behavior.

### Registration

Do not register the custom element as an import-time side effect. Export an explicit idempotent registration function:

```ts
registerDaoTermPopoverElement();
```

Adapters call this on the client before creating `<dao-term-popover>`. The function should no-op if `customElements.get('dao-term-popover')` already exists.

### Element API

Use typed properties or methods for structured data, not JSON attributes.

Recommended shape:

```ts
popover.configure({
  anchor,
  records: {
    primary,
    alternatives,
  },
  actionLabel,
});
```

The configured records should contain display-ready labels. Business text belongs to adapters, not the UI primitive.

Recommended display fields:

- `id`
- `kind`
- `title`
- `href`
- optional `summary`
- optional `category`
- optional `embedHref`
- `badgeLabel`

### Events

Use CustomEvent events to keep navigation host-owned:

- `dao-term-popover-open`: user activates the current primary record's main action
- `dao-term-popover-close`: popover closes
- `dao-term-popover-change`: current primary record changes after selecting an alternative

Event `detail` should include the current record. The host must not need to look it up in a widget registry.

### Interaction And Accessibility

The shared popover contract:

- opening does not force focus into the popover
- Escape closes the popover and restores focus to the anchor when possible
- outside pointerdown closes the popover
- main action and alternative buttons are keyboard reachable
- the current alternative is marked with `aria-current="true"` or equivalent
- the container uses `role="dialog"`
- `aria-label` follows the current primary record title
- selecting an alternative updates the main card in place and does not navigate

### Styling

Keep popover styles inside the Web Component Shadow DOM so the same element works on the main site and inside third-party host pages.

Styling constraints:

- no dependency on main-site global CSS
- no host-page CSS leakage
- expose limited CSS custom properties for host theming
- use `rem` for spacing, sizing caps, borders, and text sizing
- use `dvh`/`dvw` for viewport bounds
- do not introduce mobile layout dimensions in hardcoded `px`
- keep the compact visual direction of the current widget popover

## Build And Release

Source changes should be committed; generated public widget bundles should not.

Verification should include `pnpm build:script` to ensure the widget runtime still builds, but leave generated `public/scripts/**/latest` output untracked.

## Test Plan

Add or update focused regression coverage:

- `src/domain/term-resolution.test.ts`
  - title-match priority
  - numeric priority
  - kind fallback
  - stable id fallback
  - longest non-overlapping matching
  - alternatives limited to the accepted matched term
- `src/widget/term-matcher.test.ts`
  - widget primary match remains stable
  - alternatives are exposed for duplicate terms
- `src/server/agent-markdown.test.ts`
  - duplicate terms emit only the primary Markdown link
  - title-match can beat character fallback
- main-site Markdown tests
  - single-candidate terms keep current navigation behavior
  - multi-candidate terms open the shared popover
  - alternative selection does not navigate
  - popover main action delegates to document navigation on standalone pages
  - popover main action delegates to modal navigation on modal/embed pages
- widget popover tests
  - shared popover renders the compact card
  - alternative selection switches the main card
  - widget main action opens the selected record's embed iframe

Before any Next.js implementation changes, read the relevant local docs under `node_modules/next/dist/docs/`, especially App Router client/server component and navigation docs.
