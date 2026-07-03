# Architecture Refactor Todo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete all open architecture refactor items in `docs/todo/todo.markdown`.

**Architecture:** Keep App Router route chrome in layouts, centralize cross-modal lifecycle behavior in shared hooks, and move shared route/content logic out of large UI components. Preserve static modal route contracts and browser-only portrait/query display state.

**Tech Stack:** Next.js App Router, React client/server components, Jest, Testing Library, TypeScript.

---

### Task 1: Modal Route Session Audit

**Files:**
- Verify: `src/components/useModalRouteSession.ts`
- Verify: `src/components/CharacterModalShell.tsx`
- Verify: `src/components/LoreModalShell.tsx`
- Verify: `src/app/modal-routing.test.ts`
- Modify: `docs/todo/todo.markdown`

- [ ] **Step 1: Run focused tests**

Run: `pnpm test --runInBand src/components/useModalRouteSession.test.tsx src/app/modal-routing.test.ts`

Expected: PASS, proving character and lore shells consume `useModalRouteSession` and route session primitives stay centralized.

- [ ] **Step 2: Mark item complete**

Update item 1 in `docs/todo/todo.markdown` from `Status: TODO` to `Status: DONE`.

### Task 2: Changelog Layout Chrome

**Files:**
- Modify: `src/components/WikiRouteHeader.tsx`
- Modify: `src/app/changelog/layout.tsx`
- Modify: `src/app/changelog/page.tsx`
- Modify: `src/app/changelog/page.prefetch.test.tsx`
- Modify: `docs/todo/todo.markdown`

- [ ] **Step 1: Write failing layout/page boundary tests**

Add assertions that `ChangelogLayout` renders `WikiRouteHeader` navigation, breadcrumb current page `更新日志`, version directory links, and child timeline content; add static assertions that `ChangelogPage` no longer renders `c-header`, `c-changelog__sidebar`, or `WikiRouteHeader`.

- [ ] **Step 2: Run red test**

Run: `pnpm test --runInBand src/app/changelog/page.prefetch.test.tsx`

Expected: FAIL before the layout migration because fixed chrome still lives in `page.tsx`.

- [ ] **Step 3: Implement layout migration**

Extend `WikiRouteHeader` with `section: 'changelog'`, make `/changelog` active, return breadcrumb `[更新日志]`, move the changelog shell/sidebar into `src/app/changelog/layout.tsx`, and leave `src/app/changelog/page.tsx` focused on hero plus `ChangelogTimeline`.

- [ ] **Step 4: Run green test**

Run: `pnpm test --runInBand src/app/changelog/page.prefetch.test.tsx`

Expected: PASS.

### Task 3: Gallery Route/State/View Boundaries

**Files:**
- Create: `src/components/gallery/useGalleryFilters.ts`
- Create: `src/components/gallery/useGalleryModalOpening.ts`
- Create: `src/components/gallery/useSharePendingModalTarget.ts`
- Modify: `src/components/GalleryClient.tsx`
- Modify: `src/components/GalleryClient.test.tsx`
- Modify: `docs/todo/todo.markdown`

- [ ] **Step 1: Write failing structural and behavior tests**

Add assertions that `GalleryClient` imports the three gallery hooks, no longer defines `useQueryStateSet`, no longer owns share pending path parsing helpers, and still preserves background filters and female portrait display paths.

- [ ] **Step 2: Run red test**

Run: `pnpm test --runInBand src/components/GalleryClient.test.tsx`

Expected: FAIL before hook extraction because the imports/files do not exist or helpers remain inline.

- [ ] **Step 3: Extract hooks**

Move query/filter preservation into `useGalleryFilters`, modal route target/open/prefetch logic into `useGalleryModalOpening`, and queued share-modal consumption into `useSharePendingModalTarget`. Keep `GalleryClient` as page composition.

- [ ] **Step 4: Run green test**

Run: `pnpm test --runInBand src/components/GalleryClient.test.tsx`

Expected: PASS.

### Task 4: Shared Portrait Route State

**Files:**
- Create: `src/domain/portraitRouteState.ts`
- Create: `src/domain/portraitRouteState.test.ts`
- Modify: `src/components/StandaloneCharacterPage.tsx`
- Modify: `src/components/CharacterModalShell.tsx`
- Modify: `src/components/StandaloneCharacterPage.test.tsx`
- Modify: `src/components/CharacterModalShell.test.tsx`
- Modify: `docs/todo/todo.markdown`

- [ ] **Step 1: Write failing pure helper tests**

Cover explicit `portrait=female`, global female default, hydration wait, unsupported female fallback to male for male characters, unsupported cleanup for non-male characters, and URL replacement preserving hash.

- [ ] **Step 2: Run red test**

Run: `pnpm test --runInBand src/domain/portraitRouteState.test.ts`

Expected: FAIL before the shared helper exists.

- [ ] **Step 3: Implement shared helpers**

Create `resolvePortraitRouteState`, `replacePortraitSearchParam`, and `characterPathWithPortrait`, then update standalone and modal shells to use them.

- [ ] **Step 4: Run green tests**

Run: `pnpm test --runInBand src/domain/portraitRouteState.test.ts src/components/StandaloneCharacterPage.test.tsx src/components/CharacterModalShell.test.tsx`

Expected: PASS.

### Task 5: Markdown/Content Module Split

**Files:**
- Create: `src/components/InfoGrid.tsx`
- Create: `src/components/MarkdownSection.tsx`
- Create: `src/components/SharedFragmentHighlight.tsx`
- Create: `src/components/markdownTermLinks.ts`
- Modify: `src/components/CharacterDetailContent.tsx`
- Modify: `src/components/StandaloneCharacterPage.tsx`
- Modify: `src/components/LorePages.tsx`
- Modify: `src/components/LoreModalShell.tsx`
- Modify: `src/components/CharacterDetailContent.test.tsx`
- Modify: `src/components/CharacterDetailContent.prefetch.test.tsx`
- Modify: `docs/todo/todo.markdown`

- [ ] **Step 1: Write failing structural tests**

Add assertions that `MarkdownSection` imports from `./MarkdownSection`, `InfoGrid` imports from `./InfoGrid`, and `CharacterDetailContent.tsx` no longer defines `remarkTermLinks`, `SharedFragmentHighlight`, or `MarkdownSection`.

- [ ] **Step 2: Run red tests**

Run: `pnpm test --runInBand src/components/CharacterDetailContent.test.tsx src/components/CharacterDetailContent.prefetch.test.tsx`

Expected: FAIL before the module split.

- [ ] **Step 3: Move shared modules**

Move markdown plugin/link handling into `markdownTermLinks.ts`, highlight wrapper into `SharedFragmentHighlight.tsx`, markdown renderer into `MarkdownSection.tsx`, and character facts into `InfoGrid.tsx`. Keep `CharacterDetailContent` as detail composition only.

- [ ] **Step 4: Run green tests**

Run: `pnpm test --runInBand src/components/CharacterDetailContent.test.tsx src/components/CharacterDetailContent.prefetch.test.tsx src/components/LorePages.test.tsx`

Expected: PASS for the available matching tests.

### Task 6: Final Verification

**Files:**
- Verify: full repo

- [ ] **Step 1: Run targeted suite**

Run: `pnpm test --runInBand src/components/useModalRouteSession.test.tsx src/app/modal-routing.test.ts src/app/changelog/page.prefetch.test.tsx src/components/GalleryClient.test.tsx src/domain/portraitRouteState.test.ts src/components/StandaloneCharacterPage.test.tsx src/components/CharacterModalShell.test.tsx src/components/CharacterDetailContent.test.tsx src/components/CharacterDetailContent.prefetch.test.tsx`

Expected: PASS.

- [ ] **Step 2: Run typecheck and lint**

Run: `pnpm exec tsc -b --pretty false`

Expected: PASS.

Run: `pnpm lint`

Expected: PASS.

- [ ] **Step 3: Run build if targeted verification is stable**

Run: `pnpm build`

Expected: PASS.
