# Root Modal Version Switch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix modal version switching so the background Gallery stays on its current version while the visible modal route content swaps to the selected version.

**Architecture:** Ordinary Gallery character modals should be owned by the root `@modal` slot only. The standalone `/[version]/characters/[name]` page remains the hard-navigation detail page, while soft navigation from Gallery is intercepted by `src/app/@modal/(.)[version]/characters/[name]/page.tsx`. Changelog keeps its own scoped `@modal` slot because it has a distinct background context.

**Tech Stack:** Next.js App Router 16, React 19, TypeScript, Jest with React Testing Library, pnpm, Vercel dev/build.

---

## Scope Check

The approved spec is one subsystem: App Router modal ownership for ordinary Gallery character details. It does not change generated data, OG rendering, share storage, R2 images, or UI styling.

## File Structure

- Modify: `src/app/modal-routing.test.ts`
  - Owns filesystem-level route contract tests. This will become the guard that ordinary Gallery character modals are root-slot only, while changelog keeps a scoped slot.
- Modify: `src/app/[version]/layout.tsx`
  - Owns only the version page child route wrapper. It should render `children` and should not accept or render a `modal` parallel route prop after this change.
- Delete: `src/app/[version]/@modal/default.tsx`
  - Removes the ordinary Gallery version-scoped modal slot fallback.
- Delete: `src/app/[version]/@modal/[...catchAll]/page.tsx`
  - Removes the ordinary Gallery version-scoped modal catch-all.
- Delete: `src/app/[version]/@modal/(.)characters/[name]/page.tsx`
  - Removes same-version ordinary Gallery character modal re-export.
- Delete: `src/app/[version]/@modal/(.)characters/[name]/loading.tsx`
  - Removes same-version ordinary Gallery character modal loading re-export.
- Delete: `src/app/[version]/@modal/(..)[version]/characters/[name]/page.tsx`
  - Removes cross-version ordinary Gallery character modal re-export.
- Delete: `src/app/[version]/@modal/(..)[version]/characters/[name]/loading.tsx`
  - Removes cross-version ordinary Gallery character modal loading re-export.
- Leave unchanged: `src/app/@modal/(.)[version]/characters/[name]/page.tsx`
  - Continues to fetch modal data from `src/server/character-data.ts` and SSG params.
- Leave unchanged: `src/components/CharacterModalShell.tsx`
  - Existing normal Gallery version switching already uses `router.replace(characterPath(...), { scroll: false })`. Changelog-specific internal href logic remains scoped behind `modalRouteScope === 'changelog'`.

## Task 1: Read The Current Next.js Route Rules

**Files:**
- Read: `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/intercepting-routes.md`
- Read: `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/parallel-routes.md`
- Read: `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-static-params.md`
- Read: `docs/superpowers/specs/2026-06-16-daoyuan-root-modal-version-switch-design.md`

- [ ] **Step 1: Read Intercepting Routes docs**

Run:

```bash
sed -n '1,140p' node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/intercepting-routes.md
```

Expected: output includes `(.)`, `(..)`, and the statement that `@slot` folders are slots, not route segments.

- [ ] **Step 2: Read Parallel Routes modal behavior**

Run:

```bash
sed -n '75,110p' node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/parallel-routes.md
sed -n '220,470p' node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/parallel-routes.md
```

Expected: output states soft navigation preserves slot active state and modal slots need `default.tsx` / catch-all pages that return `null`.

- [ ] **Step 3: Read SSG route param docs**

Run:

```bash
sed -n '1,90p' node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-static-params.md
```

Expected: output states `generateStaticParams` statically generates dynamic routes and runs during `next build`.

- [ ] **Step 4: Read the approved design spec**

Run:

```bash
sed -n '1,220p' docs/superpowers/specs/2026-06-16-daoyuan-root-modal-version-switch-design.md
```

Expected: output includes the root-only ordinary Gallery modal route structure and the requirement that background Gallery stays unchanged when the modal version changes.

## Task 2: Update The Route Contract Test First

**Files:**
- Modify: `src/app/modal-routing.test.ts`
- Test: `src/app/modal-routing.test.ts`

- [ ] **Step 1: Replace the old ordinary Gallery modal slot test**

In `src/app/modal-routing.test.ts`, replace the test named `keeps the character modal mounted in slots that match root and version-level navigation` with this exact test:

```ts
  it('keeps ordinary gallery character modals in the root slot only', () => {
    const rootModalDefaultPath = resolve(process.cwd(), 'src/app/@modal/default.tsx');
    const rootModalCatchAllPath = resolve(process.cwd(), 'src/app/@modal/[...catchAll]/page.tsx');
    const rootModalPagePath = resolve(process.cwd(), 'src/app/@modal/(.)[version]/characters/[name]/page.tsx');
    const rootModalLoadingPath = resolve(process.cwd(), 'src/app/@modal/(.)[version]/characters/[name]/loading.tsx');
    const versionLayoutPath = resolve(process.cwd(), 'src/app/[version]/layout.tsx');
    const versionModalRootPath = resolve(process.cwd(), 'src/app/[version]/@modal');

    expect(existsSync(rootModalDefaultPath)).toBe(true);
    expect(existsSync(rootModalCatchAllPath)).toBe(true);
    expect(readFileSync(rootModalPagePath, 'utf8')).toContain('CharacterModalShell');
    expect(readFileSync(rootModalPagePath, 'utf8')).toContain('generateStaticParams');
    expect(readFileSync(rootModalLoadingPath, 'utf8')).toContain('CharacterModalLoadingState');
    expect(readFileSync(versionLayoutPath, 'utf8')).not.toContain('modal');
    expect(existsSync(versionModalRootPath)).toBe(false);
  });
```

- [ ] **Step 2: Run the route contract test and confirm it fails before implementation**

Run:

```bash
pnpm test --runTestsByPath src/app/modal-routing.test.ts --runInBand
```

Expected: FAIL. The failure should include `Expected substring: not "modal"` for `src/app/[version]/layout.tsx` or `Expected: false / Received: true` for `src/app/[version]/@modal`.

## Task 3: Remove The Version-Scoped Ordinary Gallery Modal Slot

**Files:**
- Modify: `src/app/[version]/layout.tsx`
- Delete: `src/app/[version]/@modal/default.tsx`
- Delete: `src/app/[version]/@modal/[...catchAll]/page.tsx`
- Delete: `src/app/[version]/@modal/(.)characters/[name]/page.tsx`
- Delete: `src/app/[version]/@modal/(.)characters/[name]/loading.tsx`
- Delete: `src/app/[version]/@modal/(..)[version]/characters/[name]/page.tsx`
- Delete: `src/app/[version]/@modal/(..)[version]/characters/[name]/loading.tsx`
- Test: `src/app/modal-routing.test.ts`

- [ ] **Step 1: Delete the version-scoped modal files**

Use `apply_patch` with these delete hunks:

```patch
*** Begin Patch
*** Delete File: src/app/[version]/@modal/default.tsx
*** Delete File: src/app/[version]/@modal/[...catchAll]/page.tsx
*** Delete File: src/app/[version]/@modal/(.)characters/[name]/page.tsx
*** Delete File: src/app/[version]/@modal/(.)characters/[name]/loading.tsx
*** Delete File: src/app/[version]/@modal/(..)[version]/characters/[name]/page.tsx
*** Delete File: src/app/[version]/@modal/(..)[version]/characters/[name]/loading.tsx
*** End Patch
```

Expected: the six files are removed from the worktree.

- [ ] **Step 2: Simplify the version layout**

Replace the entire contents of `src/app/[version]/layout.tsx` with:

```tsx
export default function VersionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
```

- [ ] **Step 3: Verify the focused route contract passes**

Run:

```bash
pnpm test --runTestsByPath src/app/modal-routing.test.ts --runInBand
```

Expected: PASS. The route contract suite should report `1 passed` test suite and all tests in `src/app/modal-routing.test.ts` passing.

- [ ] **Step 4: Inspect the staged route diff**

Run:

```bash
git diff -- src/app/modal-routing.test.ts 'src/app/[version]/layout.tsx' 'src/app/[version]/@modal'
```

Expected: diff shows the route contract test now expects no `src/app/[version]/@modal`, the version layout returns only `children`, and all six version-scoped modal files are deleted.

- [ ] **Step 5: Commit the route ownership change**

Run:

```bash
git add -A src/app/modal-routing.test.ts 'src/app/[version]/layout.tsx' 'src/app/[version]/@modal'
git commit -m "fix(modal): route gallery modals through root"
```

Expected: commit succeeds. Pre-commit may run `tsc -b`, `eslint`, Jest, and `tsx scripts/build-data.ts`; all should exit 0.

## Task 4: Run Focused Modal Regression Tests

**Files:**
- Test: `src/components/CharacterModalShell.test.tsx`
- Test: `src/app/@modal/(.)[version]/characters/[name]/page.test.tsx`
- Test: `src/app/changelog/@modal/(..)[version]/characters/[name]/page.test.tsx`

- [ ] **Step 1: Verify CharacterModalShell ordinary version switching remains canonical**

Run:

```bash
pnpm test --runTestsByPath src/components/CharacterModalShell.test.tsx --runInBand
```

Expected: PASS. This confirms:

```ts
expect(replaceMock).toHaveBeenCalledWith('/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', MODAL_NAVIGATION_OPTIONS);
expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(JSON.stringify('v51'));
expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
```

- [ ] **Step 2: Verify the root modal route remains SSG-oriented and server-data-bound**

Run:

```bash
pnpm test --runTestsByPath 'src/app/@modal/(.)[version]/characters/[name]/page.test.tsx' --runInBand
```

Expected: PASS. This confirms the root modal page still contains `generateStaticParams`, does not use `searchParams`, and renders canonical plus missing-in-version modals.

- [ ] **Step 3: Verify changelog scoped modal navigation still uses the changelog internal route**

Run:

```bash
pnpm test --runTestsByPath 'src/app/changelog/@modal/(..)[version]/characters/[name]/page.test.tsx' --runInBand
```

Expected: PASS. This confirms changelog previous/next navigation still produces paths like:

```ts
expect(target).toBe('/changelog/(..)v50/characters/%E7%92%83%E5%AE%AB%E8%8A%B1%E7%81%AB');
expect(options).toEqual({ scroll: false });
```

## Task 5: Run Boundary And Full Build Verification

**Files:**
- Test: whole repo

- [ ] **Step 1: Scan for forbidden client data boundary regressions**

Run:

```bash
rg -n "public/data|loadCharacterData|useCharacterDataCache|/api/datasets" src/app src/components src/server src/domain
```

Expected: no output.

- [ ] **Step 2: Run the full Jest suite**

Run:

```bash
pnpm test --runInBand
```

Expected: PASS with all test suites passing.

- [ ] **Step 3: Run TypeScript build mode**

Run:

```bash
pnpm exec tsc -b --pretty false
```

Expected: exit 0 with no TypeScript errors.

- [ ] **Step 4: Run lint**

Run:

```bash
pnpm lint
```

Expected: exit 0 with no ESLint warnings because the script uses `--max-warnings=0`.

- [ ] **Step 5: Run production Next build**

Run:

```bash
pnpm build
```

Expected: exit 0. The build should run `pnpm build:data` before `next build`.

- [ ] **Step 6: Run Vercel build because App Router route structure changed**

Run:

```bash
pnpm exec vercel build --yes --no-color
```

Expected: exit 0. If the known `PATH TO REGEXP ERROR` warning appears for intercepting route patterns but the command exits 0, record it as the existing non-blocking Vercel route-pattern warning and continue.

## Task 6: Browser Smoke Test The Real Modal Flow

**Files:**
- Runtime verification only

- [ ] **Step 1: Check whether port 3000 already serves this project**

Run:

```bash
curl -s -o /tmp/daoyuan-v51.html -w "%{http_code}" http://127.0.0.1:3000/v51
```

Expected: `200` means reuse the existing server. Any other status means start the server in Step 2.

- [ ] **Step 2: Start Vercel dev only if Step 1 did not return 200**

Run:

```bash
pnpm exec vercel dev --listen 3000
```

Expected: server listens on `http://127.0.0.1:3000`. Keep this process running until browser smoke is complete.

- [ ] **Step 3: Open the Gallery route in the in-app Browser**

Navigate Browser to:

```text
http://127.0.0.1:3000/v51
```

Expected: Gallery loads with the page version selector showing 5.1.

- [ ] **Step 4: Open a character modal from the Gallery**

Click a visible character card for `林若悠`.

Expected: URL becomes:

```text
http://127.0.0.1:3000/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0
```

Expected: a dialog named `林若悠` is visible and `.c-character-modal__version-tag` shows 5.1.

- [ ] **Step 5: Switch the modal version to 4.9**

Click the `详情版本` combobox and choose `4.9`.

Expected: URL becomes:

```text
http://127.0.0.1:3000/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0
```

Expected: `.c-character-modal__version-tag` shows 4.9. The background Gallery remains the original 5.1 Gallery rather than rerendering as 4.9.

- [ ] **Step 6: Close the modal**

Click the `关闭详情` button.

Expected: URL returns to:

```text
http://127.0.0.1:3000/v51
```

Expected: the modal closes and the Gallery is still visible.

- [ ] **Step 7: Smoke test changelog still opens a scoped modal**

Navigate Browser to:

```text
http://127.0.0.1:3000/changelog
```

Click a character link in the changelog.

Expected: URL displays the canonical character path, a modal opens over the changelog page, and closing it returns to `/changelog`.

- [ ] **Step 8: Commit verification notes only if a file changed during smoke**

Run:

```bash
git status --short
```

Expected: no output. If generated files changed during `pnpm build`, inspect them with `git diff` and include only intentional generated dataset changes in a separate commit:

```bash
git add -A src/gen/datasets
git commit -m "chore(data): refresh generated datasets"
```

## Task 7: Final Worktree Audit

**Files:**
- Git state only

- [ ] **Step 1: Confirm only intended commits exist**

Run:

```bash
git log --oneline -3
```

Expected: latest commit includes `fix(modal): route gallery modals through root`. The previous commit may be the spec commit `docs(modal): document root modal switch`.

- [ ] **Step 2: Confirm the worktree is clean**

Run:

```bash
git status --short
```

Expected: no output.

- [ ] **Step 3: Summarize verification evidence**

Include these exact lines in the implementation handoff response, replacing counts only with the actual command output if Jest count changes:

```text
Implemented the root-only ordinary Gallery modal route structure.
Focused route/modal tests passed.
Full verification passed: pnpm test --runInBand, pnpm exec tsc -b --pretty false, pnpm lint, pnpm build.
Vercel build passed, with only the known intercepting-route warning if it appeared.
Browser smoke confirmed modal version switch updates modal content while keeping the background Gallery unchanged.
```
