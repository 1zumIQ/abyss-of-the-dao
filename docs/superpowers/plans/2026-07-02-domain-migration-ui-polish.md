# Domain Migration UI Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the legacy-domain migration banner and `/migrate` import page visually match the existing DaoYuan gallery while preserving migration behavior.

**Architecture:** Keep the existing client-side migration data flow unchanged. Update only presentation markup, accessible copy, and CSS under the existing BEM component classes.

**Tech Stack:** Next.js App Router, React client components, Jest + Testing Library, Tailwind/shadcn primitives, project-global CSS.

---

### Task 1: Banner Information Hierarchy

**Files:**
- Modify: `src/components/DomainMigrationBanner.test.tsx`
- Modify: `src/components/DomainMigrationBanner.tsx`
- Modify: `src/styles.css`

- [x] **Step 1: Write failing tests**

Add assertions that the banner exposes a compact eyebrow, primary title, and scoped action group:

```tsx
expect(await screen.findByText('旧域名')).toBeInTheDocument();
expect(screen.getByText('收藏与版本迁移')).toBeInTheDocument();
expect(screen.getByRole('group', { name: '迁移操作' })).toBeInTheDocument();
```

- [x] **Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- --runTestsByPath src/components/DomainMigrationBanner.test.tsx --runInBand
```

Expected: FAIL because the new eyebrow/title/action group do not exist yet.

- [x] **Step 3: Implement minimal markup and CSS**

Update `DomainMigrationBanner.tsx` to render the new eyebrow/title structure and action group. Update `src/styles.css` to style the banner as a gallery-native migration strip using existing `--panel`, `--gold`, `--jade`, and `--line` tokens.

- [x] **Step 4: Run test to verify it passes**

Run:

```bash
pnpm test -- --runTestsByPath src/components/DomainMigrationBanner.test.tsx --runInBand
```

Expected: PASS.

### Task 2: Import Page Control Panel

**Files:**
- Modify: `src/components/DomainMigrationImport.test.tsx`
- Modify: `src/components/DomainMigrationImport.tsx`
- Modify: `src/styles.css`

- [x] **Step 1: Write failing tests**

Add assertions that `/migrate` exposes a manual fallback section and status rail:

```tsx
expect(await screen.findByText('迁移控制台')).toBeInTheDocument();
expect(screen.getByText('手动导入')).toBeInTheDocument();
expect(screen.getByText('自动导入会在打开迁移链接后立即执行。')).toBeInTheDocument();
```

- [x] **Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- --runTestsByPath src/components/DomainMigrationImport.test.tsx --runInBand
```

Expected: FAIL because the new control-panel copy does not exist yet.

- [x] **Step 3: Implement minimal markup and CSS**

Update `DomainMigrationImport.tsx` so `/migrate` has a visual header, compact status rail, manual import section, and unchanged submit/success/error behavior. Update `src/styles.css` with responsive layout rules using rem/dvh/% units.

- [x] **Step 4: Run test to verify it passes**

Run:

```bash
pnpm test -- --runTestsByPath src/components/DomainMigrationImport.test.tsx --runInBand
```

Expected: PASS.

### Task 3: Verification

**Files:**
- No source edits expected.

- [x] **Step 1: Run migration test suite**

```bash
pnpm test -- --runTestsByPath src/domain/preferenceMigration.test.ts src/domain/preferences.test.ts src/components/UserPreferencesProvider.test.tsx src/components/DomainMigrationBanner.test.tsx src/components/DomainMigrationImport.test.tsx --runInBand
```

Expected: PASS.

- [x] **Step 2: Run typecheck and lint**

```bash
pnpm exec tsc -b --pretty false
pnpm lint
```

Expected: both exit 0.

- [x] **Step 3: Browser verification**

Use the running `vercel dev` server on port 3000:

- Legacy desktop: `http://127.0.0.1:3000/v52` shows polished migration banner, no new-domain banner on `localhost`.
- Migrate page: `http://localhost:3000/migrate` shows polished control panel.
- Mobile legacy viewport around `390x844` keeps the banner bottom-aligned and readable.

Expected: no relevant console warnings/errors, no framework overlay, UI is readable in tested viewports.
