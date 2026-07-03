# Architecture Refactor Todo

Source: architecture review on 2026-07-03.

## 1. Extract shared modal route session logic

- Priority: P1
- Status: TODO
- Current issue: `CharacterModalShell` and `LoreModalShell` both maintain modal route depth, pending route state, close/back behavior, linked modal navigation, and share-entry detours. This duplicates route lifecycle logic and can drift when modal behavior changes.
- Target direction: Extract a shared hook such as `useModalRouteSession` / `useModalLifecycle` that owns pending path reconciliation, depth tracking, close target handling, linked route push/replace, and share detour behavior.
- Key files:
  - `src/components/CharacterModalShell.tsx`
  - `src/components/LoreModalShell.tsx`
  - `src/components/RouteModalCoordinator.tsx`
  - `src/navigation/modalHistory.ts`
  - `src/navigation/modalRouteTargets.ts`
- Acceptance notes: Character and lore modal shells should keep only content-specific UI and interaction code. Existing modal history regression coverage should continue to pass.

## 2. Move changelog fixed route chrome into layout

- Priority: P2
- Status: TODO
- Current issue: `/changelog` page renders fixed header, breadcrumbs, main shell, and version directory inside `page.tsx`, while `changelog/layout.tsx` only wraps modal providers. This does not match the App Router layout model for shared/persistent route UI.
- Target direction: Move changelog header, breadcrumbs, reader shell, and version directory into `src/app/changelog/layout.tsx` or dedicated layout components. Keep `page.tsx` focused on route-unique timeline content.
- Key files:
  - `src/app/changelog/layout.tsx`
  - `src/app/changelog/page.tsx`
  - `src/components/WikiRouteHeader.tsx`
  - `src/components/ChangelogTimeline.tsx`
- Acceptance notes: `WikiRouteHeader` should support changelog navigation state without duplicating markup already used by character/lore routes.

## 3. Split GalleryClient into route, state, and view boundaries

- Priority: P2
- Status: TODO
- Current issue: `GalleryClient` currently owns URL query state, preserved background filters, share pending modal targets, portrait route helpers, modal opening orchestration, prefetching, filtering, and the rendered gallery shell.
- Target direction: Extract focused hooks/modules such as `useGalleryFilters`, `useGalleryModalOpening`, and `useSharePendingModalTarget`. Consider a `[version]/(gallery)/layout.tsx` shell for fixed gallery page chrome if it will be shared across nested gallery surfaces.
- Key files:
  - `src/components/GalleryClient.tsx`
  - `src/app/[version]/(gallery)/page.tsx`
  - `src/navigation/modalRouteTargets.ts`
  - `src/navigation/shareModalNavigation.ts`
  - `src/domain/filterCharacters.ts`
- Acceptance notes: Filtering, modal opening, share detour, and version switching should each have a clear owner and targeted tests.

## 4. Extract shared portrait route state

- Priority: P2
- Status: TODO
- Current issue: Standalone detail pages and modal detail pages duplicate portrait query parsing, fallback/default portrait handling, URL normalization, and `window.history.replaceState` updates.
- Target direction: Extract shared pure helpers and/or a hook such as `usePortraitRouteState` for resolving active portrait variant, explicit share variant, hydration waiting, and URL normalization.
- Key files:
  - `src/components/StandaloneCharacterPage.tsx`
  - `src/components/CharacterModalShell.tsx`
  - `src/domain/character.ts`
  - `src/domain/characterRoute.ts`
- Acceptance notes: Female portrait behavior, invalid portrait query cleanup, default portrait preference, and share portrait state should behave identically in standalone and modal detail views.

## 5. Split markdown and shared content utilities out of CharacterDetailContent

- Priority: P3
- Status: TODO
- Current issue: `CharacterDetailContent.tsx` contains markdown parsing, remark term-link plugins, pseudo-protocol handling, shared-fragment highlighting, popover positioning, `InfoGrid`, and the detail UI in one large client module.
- Target direction: Split reusable markdown/content logic into smaller modules, for example `MarkdownSection.tsx`, `markdownTermLinks.ts`, `SharedFragmentHighlight.tsx`, and `InfoGrid.tsx`.
- Key files:
  - `src/components/CharacterDetailContent.tsx`
  - `src/components/LorePages.tsx`
  - `src/components/LoreModalShell.tsx`
  - `src/navigation/modalTermLinks.ts`
- Acceptance notes: Character, lore, modal, and standalone views should import the same markdown/linking primitives rather than reaching through character detail UI internals.
