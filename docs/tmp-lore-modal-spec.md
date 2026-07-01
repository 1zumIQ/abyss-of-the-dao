# Temporary Spec: Lore Entry Route Modal

Status: locked for implementation
Date: 2026-07-01

This temporary spec is the implementation source of truth for adding lore entry modals. If implementation details conflict with this document, update the spec first or stop for product clarification.

## Goal

Add lore entry modals that match the existing character modal style and routing model while reusing the current route-modal system. Lore modals must work in the same modal layer used by Gallery, Share, and Changelog, but they do not expand share or favorite product scope.

## Modal Scope

- Only concrete lore entries open as modals: `/{version}/lore/{category}/{entry}`.
- Lore index pages and lore category pages remain full pages only.
- Hard navigation or refresh of a lore entry URL renders the existing standalone lore entry page.
- Soft navigation from an active modal opens the lore entry in the modal slot, following the existing character modal contract.

## Context Entry Points

- Gallery: no lore cards are added to the character gallery. Lore opens only from links inside an already-open modal.
- Share: character share landing remains character-only. Lore can open from links inside the shared character modal.
- Changelog: no lore entry cards or direct lore sections are added. Lore opens only from links inside a character modal opened from changelog.

## Share And Favorite Scope

- Lore modals do not show share controls.
- Lore modals do not show favorite controls.
- No lore short-link, OG, share payload, share store, or fragment-comment sharing is added in this phase.
- Existing character share behavior must remain unchanged.

## Route Target Model

Implement typed modal targets as first-class values, not ad hoc string branches.

Required target shapes:

```ts
type CharacterModalTarget = {
  kind: 'character';
  version: VersionKey;
  name: string;
};

type LoreModalTarget = {
  kind: 'lore';
  version: VersionKey;
  entry: Pick<LoreRecord, 'id' | 'category' | 'title'>;
};

type RouteModalTarget = CharacterModalTarget | LoreModalTarget;
```

The shared target helper should own:

- canonical path generation
- scoped modal href generation
- optional display path generation
- loading label generation
- target identity/key generation

The existing character route behavior must be preserved when moved into the typed target helper.

## Route Scopes

Lore modal route resolution follows the same scope rules as character modal route resolution:

- `target.version` is the content version for character and lore routes.
- Gallery scope uses the modal background version only for the hidden modal slot prefix, plus preserved Gallery background search.
- Share scope detours back to the Gallery close target before opening a pending target, same as character modal navigation.
- Changelog scope keeps the visible URL canonical and uses changelog modal slot routing.

Query cleanup rules from character modal routes still apply. Share-specific query state must not leak into Gallery background search.

Expected route shapes:

- canonical/display path: `/{targetVersion}/lore/{category}/{entry}`
- Gallery hidden href: `/{backgroundVersion}/modal/{targetVersion}/lore/{category}/{entry}`
- Changelog hidden href: `/changelog/(..){targetVersion}/lore/{category}/{entry}`

## Cross-Type Linking

- Character modal to lore modal uses the current character modal version.
- Lore modal to character modal uses the current lore modal version.
- If a character is absent from that version, use the existing missing-character modal behavior.
- Link/history behavior is link-driven: clicking links pushes modal history, and the modal back button returns to the previous modal target.
- Closing the modal closes the whole modal stack back to Gallery, Share, or Changelog background as today.

## Navigation Controls

- Lore modals keep the modal back button when modal history depth is greater than zero.
- Lore modals keep the close button.
- Lore modals do not have previous/next buttons.
- Lore modals do not respond to mobile left/right swipe navigation.
- Character previous/next and mobile swipe behavior remains character-only.
- No mixed character/lore previous-next sequence is introduced.

## Version Behavior

- Lore modal displays the current version as a static tag.
- Lore modal does not include a version selector in this phase.
- Lore modal does not attempt cross-version fallback or disabled version states.

## Visual Layout

Lore modal uses a no-media reading layout:

- same backdrop, modal chrome, close/back controls, focus handling, and route-modal animation language as character modal
- desktop: wide reading modal, no left image/media panel
- mobile: same small-window modal feel as character modal, but without image expand/collapse behavior
- content structure: title area, version/category badges, entry ID and keywords info grid, markdown body
- no lore directory sidebar or mobile directory details inside the modal

Custom classes should follow BEM naming and project namespace conventions, preferably `c-lore-modal__...` or shared neutral modal names where genuinely reusable.

CSS units must follow `AGENTS.md`:

- avoid hardcoded `px` for mobile modal layout control
- use `dvh` for viewport height bounds
- use `rem`, `%`, `vw`, and `clamp()`/`min()` for sizing and spacing

## Link Styling And Priority

- Character links and lore links must have visibly different styles.
- Automatic link priority is character first, lore second.
- If a term can resolve to both a character name/alias and a lore title/key, it opens the character modal.
- Lore links should keep a distinct visual treatment from `.c-character-link`, extending or refining the current `.c-lore-link` behavior.

## Loading State

- Lore modal uses a reading-style loading skeleton.
- Do not reuse the character left-image/right-text loading shape for lore.
- The loading skeleton still uses the same backdrop and modal chrome.

## Reuse Requirements

Prefer extracting shared route-modal infrastructure over copying character modal logic:

- typed target helpers
- modal frame/chrome behavior
- close/back stack behavior
- route opening coordinator integration
- scoped route target resolution
- markdown link routing

Do not force lore content through `CharacterModalShell`. Character-only behavior such as portrait loading, preview zoom, favorite, share controls, version selector, and swipe previous/next must remain isolated.

## Verification Targets

At minimum, implementation should cover:

- typed target helper unit tests for character and lore canonical/scoped routes
- markdown link priority tests: character wins over lore when terms collide
- Gallery smoke: character modal opens, lore link opens lore modal, back returns to character, close returns to Gallery
- Share smoke: shared character modal opens, lore link detours through the existing Gallery close target before opening lore, and close returns to that close target rather than preserving `/share/*`
- Changelog smoke: changelog character modal opens, lore link opens lore modal, close returns to changelog
- hard-load lore entry URL still renders the standalone lore page
- existing character modal tests remain passing
