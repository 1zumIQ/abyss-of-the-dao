# Daoyuan Modal Version State Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the page version selector tied to the local default version while share and detail modals can view and switch their own temporary version without full-page flicker.

**Architecture:** Reuse the existing versioned JSON files and `VersionKey` model. Split frontend state into a page version backed by localStorage and a modal version stored only while the modal is open, with a small in-memory cache shared by page and modal data loads. Update `CharacterModal` to show a compact version tag plus version switcher, and to render loading, error, or unavailable states inside the modal instead of changing the page.

**Tech Stack:** TypeScript, React 19, Vite, Vitest, Testing Library, existing shadcn/Radix select components, CSS in `src/styles.css`.

---

## Scope Check

The build-time versioned data, shared `VersionKey` helpers, share API, and OG rendering are already implemented by the existing versioned-character-data work. This plan only changes frontend runtime behavior:

- page default version stays localStorage-backed;
- URL and short-link share versions open a modal-scoped version;
- modal version switching never writes localStorage;
- page version switching does not clear the whole page into loading;
- modal UI shows the current version tag and switcher for both normal and share modals.

## File Structure

- Create `src/domain/characterLookup.ts`: one helper for finding a character by primary name or alias in a specific `CharacterData`.
- Create `src/domain/characterLookup.test.ts`: focused helper tests for name and alias lookup.
- Create `src/hooks/useCharacterDataCache.ts`: small in-memory version data cache used by `App`; it wraps `loadCharacterData` and deduplicates already-loaded versions.
- Modify `src/App.tsx`: split `pageVersion` from `modalVersion`, keep old page data visible while loading a new page version, resolve shares into modal state, and pass modal-only version controls to `CharacterModal`.
- Modify `src/App.test.tsx`: update old share-version expectations and add regression tests for localStorage, modal close behavior, modal switching, and page loading flicker.
- Modify `src/components/FilterPanel.tsx`: allow `VersionControl` to expose a modal-specific accessible label while reusing the existing selector UI.
- Modify `src/components/CharacterModal.tsx`: show a version tag and modal version selector for ready ordinary and share modals.
- Create `src/components/ModalVersionState.tsx`: render loading, error, or unavailable states inside a modal shell when the selected character is not available for the current modal version.
- Modify `src/styles.css`: add modal version controls and modal state styles using `rem`, `%`, `vw`, and `dvh` units, not hardcoded mobile layout `px`.
- Modify `src/styles.test.ts`: assert the new modal version styles exist and use responsive units.

## Task 1: Character Lookup Helper

**Files:**
- Create: `src/domain/characterLookup.ts`
- Create: `src/domain/characterLookup.test.ts`

- [ ] **Step 1: Write failing lookup tests**

Create `src/domain/characterLookup.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { CharacterData } from './character';
import { findCharacterByName } from './characterLookup';

const data = {
  schemaVersion: 2,
  sourceVersion: 'v49',
  generatedAt: '2026-06-11T00:00:00.000Z',
  stats: {
    sourceEntries: 2,
    characterCount: 2,
    imageCount: 2,
    excludedEntries: 0,
    namelessCount: 0,
    missingRealmCount: 0,
    missingImageCount: 0,
  },
  characters: [
    {
      id: 1,
      name: '林若悠',
      aliases: ['玉灵宫圣女'],
      enabled: true,
      sourceComment: '',
      affiliation: '玉灵宫',
      identity: '玉灵宫圣女',
      position: '',
      gender: '女',
      world: '仙界',
      realm: '玄仙初期',
      realmTier: '玄仙境',
      race: '人族',
      appearance: '',
      personality: '',
      ability: '',
      deeds: '',
      rawText: '林若悠',
      image: 'lin.png',
    },
    {
      id: 2,
      name: '乔梦玉',
      aliases: [],
      enabled: true,
      sourceComment: '',
      affiliation: '阵天宗',
      identity: '阵天宗宗主',
      position: '',
      gender: '女',
      world: '玄天界',
      realm: '合体后期',
      realmTier: '合体期',
      race: '人族',
      appearance: '',
      personality: '',
      ability: '',
      deeds: '',
      rawText: '乔梦玉',
      image: '',
    },
  ],
} satisfies CharacterData;

describe('findCharacterByName', () => {
  it('finds a character by primary name', () => {
    expect(findCharacterByName(data, '林若悠')?.name).toBe('林若悠');
  });

  it('finds a character by alias', () => {
    expect(findCharacterByName(data, '玉灵宫圣女')?.name).toBe('林若悠');
  });

  it('returns null for empty or missing names', () => {
    expect(findCharacterByName(data, '')).toBeNull();
    expect(findCharacterByName(data, '不存在')).toBeNull();
  });
});
```

- [ ] **Step 2: Run lookup test to verify it fails**

Run:

```sh
pnpm exec vitest run src/domain/characterLookup.test.ts
```

Expected: FAIL with an import error for `./characterLookup`.

- [ ] **Step 3: Implement lookup helper**

Create `src/domain/characterLookup.ts`:

```ts
import type { CharacterData, CharacterRecord } from './character';

export function findCharacterByName(data: CharacterData | null | undefined, name: string | null | undefined): CharacterRecord | null {
  const normalizedName = typeof name === 'string' ? name.trim() : '';
  if (!data || !normalizedName) return null;

  return data.characters.find((character) => (
    character.name === normalizedName ||
    character.aliases.includes(normalizedName)
  )) ?? null;
}
```

- [ ] **Step 4: Run lookup test to verify it passes**

Run:

```sh
pnpm exec vitest run src/domain/characterLookup.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit lookup helper**

```sh
git add src/domain/characterLookup.ts src/domain/characterLookup.test.ts
git commit -m "feat(daoyuan): add character lookup helper"
```

## Task 2: App Regression Tests For Page And Modal Versions

**Files:**
- Modify: `src/App.test.tsx`

- [ ] **Step 1: Add versioned mock data and async fetch helper**

In `src/App.test.tsx`, add this after `mockV49Data`:

```ts
const mockV50Data = {
  ...mockData,
  sourceVersion: 'v50',
  characters: [
    {
      ...mockData.characters[0],
      rawText: ['现状：5.0 林若悠设定', '## 角色信息', '**身份**：玉灵宫圣女'].join('\n'),
      image: 'mid-lin.png',
    },
  ],
};

function deferredJsonResponse(data: unknown) {
  let resolveResponse!: (response: Response) => void;
  const responsePromise = new Promise<Response>((resolve) => {
    resolveResponse = resolve;
  });

  return {
    responsePromise,
    resolveResponse: () => resolveResponse({ ok: true, json: async () => data } as Response),
  };
}
```

- [ ] **Step 2: Replace the old direct-share version test**

Replace the existing test named `uses a direct share version before local storage` with this test:

```ts
it('opens a direct share in the shared version without changing the page default version', async () => {
  window.localStorage.setItem(VERSION_KEY, JSON.stringify('latest'));
  window.history.pushState(
    {},
    '',
    '/?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9A%E7%A9%BA%E6%98%8E%E5%B9%BB%E4%BD%93',
  );

  render(<App />);

  const dialog = await screen.findByRole('dialog', { name: '林若悠' });
  expect(getVersionCombobox()).toHaveTextContent('最新');
  expect(dialog).toHaveTextContent('4.9 林若悠设定');
  expect(within(dialog).getByText('4.9')).toHaveClass('modal-version-tag');
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/data\.json$/));
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/data\/v49\.json$/));
  expect(window.localStorage.getItem(VERSION_KEY)).toBe(JSON.stringify('latest'));
});
```

- [ ] **Step 3: Update fragment-share expectations that currently assume the page selector changes**

In the tests named `opens a direct fragment share with inline highlight and comment button` and `preserves a direct fragment share across StrictMode remount while cleaning the URL`, keep the share assertions but change the version-selector assertion to:

```ts
expect(getVersionCombobox()).toHaveTextContent('最新');
expect(within(dialog).getByText('4.9')).toHaveClass('modal-version-tag');
```

The first test already stores `dialog` in a local variable. In the StrictMode test, add the `getVersionCombobox()` and modal tag assertions after the `dialog` lookup.

- [ ] **Step 4: Add close-reset regression test**

Add this test after the direct-share test:

```ts
it('returns ordinary modals to the page default version after closing a shared version modal', async () => {
  const user = userEvent.setup();
  window.localStorage.setItem(VERSION_KEY, JSON.stringify('latest'));
  window.history.pushState(
    {},
    '',
    '/?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49',
  );

  render(<App />);

  const sharedDialog = await screen.findByRole('dialog', { name: '林若悠' });
  expect(sharedDialog).toHaveTextContent('4.9 林若悠设定');
  await user.click(within(sharedDialog).getByRole('button', { name: '关闭详情' }));

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  const pageCard = await screen.findByTestId('character-card-林若悠');
  await user.click(within(pageCard).getByRole('button', { name: '查看 林若悠 详情' }));

  const ordinaryDialog = await screen.findByRole('dialog', { name: '林若悠' });
  expect(ordinaryDialog).toHaveTextContent('空明幻体');
  expect(within(ordinaryDialog).getByText('最新')).toHaveClass('modal-version-tag');
  expect(window.localStorage.getItem(VERSION_KEY)).toBe(JSON.stringify('latest'));
});
```

- [ ] **Step 5: Add no-full-page-loading regression test**

Add this test after `keeps loaded characters visible when the active latest version is selected again`:

```ts
it('keeps the old page visible while a new page version loads', async () => {
  const user = userEvent.setup();
  const deferredV49 = deferredJsonResponse(mockV49Data);
  vi.mocked(fetch).mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith('/data/v49.json')) return deferredV49.responsePromise;
    return { ok: true, json: async () => mockData } as Response;
  });

  render(<App />);

  expect(await screen.findByText('林若悠')).toBeInTheDocument();
  await selectVersion(user, '4.9');

  expect(screen.queryByText('正在读取人物数据...')).not.toBeInTheDocument();
  expect(screen.getByTestId('character-card-林若悠')).toHaveTextContent('玉灵宫圣女');

  deferredV49.resolveResponse();

  const linCard = await screen.findByTestId('character-card-林若悠');
  await waitFor(() => expect(linCard).toHaveTextContent('4.9 林若悠设定'));
});
```

- [ ] **Step 6: Add modal-only version switch regression test**

Add this test near the other modal tests:

```ts
it('switches versions inside the modal without changing page version or local storage', async () => {
  const user = userEvent.setup();
  window.localStorage.setItem(VERSION_KEY, JSON.stringify('latest'));
  vi.mocked(fetch).mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith('/data/v49.json')) return { ok: true, json: async () => mockV49Data } as Response;
    if (url.endsWith('/data/v50.json')) return { ok: true, json: async () => mockV50Data } as Response;
    return { ok: true, json: async () => mockData } as Response;
  });

  render(<App />);

  const card = await screen.findByTestId('character-card-林若悠');
  await user.click(within(card).getByRole('button', { name: '查看 林若悠 详情' }));

  const dialog = await screen.findByRole('dialog', { name: '林若悠' });
  const modalVersion = within(dialog).getByRole('combobox', { name: '详情版本' });
  expect(modalVersion).toHaveTextContent('最新');

  await user.click(modalVersion);
  await user.click(await screen.findByRole('option', { name: '5.0' }));

  await waitFor(() => expect(dialog).toHaveTextContent('5.0 林若悠设定'));
  expect(getVersionCombobox()).toHaveTextContent('最新');
  expect(window.localStorage.getItem(VERSION_KEY)).toBe(JSON.stringify('latest'));
  expect(screen.getByTestId('character-card-林若悠')).toHaveTextContent('玉灵宫圣女');
});
```

- [ ] **Step 7: Add modal unavailable regression test**

Add this test after the modal-only switch test:

```ts
it('shows an in-modal unavailable state when the current character is missing in a modal version', async () => {
  const user = userEvent.setup();
  vi.mocked(fetch).mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith('/data/v50.json')) {
      return {
        ok: true,
        json: async () => ({
          ...mockV50Data,
          characters: [],
        }),
      } as Response;
    }
    return { ok: true, json: async () => mockData } as Response;
  });

  render(<App />);

  const card = await screen.findByTestId('character-card-林若悠');
  await user.click(within(card).getByRole('button', { name: '查看 林若悠 详情' }));

  const dialog = await screen.findByRole('dialog', { name: '林若悠' });
  await user.click(within(dialog).getByRole('combobox', { name: '详情版本' }));
  await user.click(await screen.findByRole('option', { name: '5.0' }));

  expect(await within(dialog).findByRole('status')).toHaveTextContent('该人物在此版本不可用');
  expect(getVersionCombobox()).toHaveTextContent('最新');
});
```

- [ ] **Step 8: Run App tests to verify they fail**

Run:

```sh
pnpm exec vitest run src/App.test.tsx
```

Expected: FAIL. The current app writes share versions to localStorage/page state, clears `data` during page switches, and does not render a modal version combobox or tag.

- [ ] **Step 9: Keep failing tests for the implementation task**

```sh
git status --short
```

Expected: `src/App.test.tsx` is modified and not committed yet. Task 4 commits these tests together with the implementation that makes them pass.

## Task 3: Version Data Cache Hook

**Files:**
- Create: `src/hooks/useCharacterDataCache.ts`

- [ ] **Step 1: Implement cache hook**

Create `src/hooks/useCharacterDataCache.ts`:

```ts
import { useCallback, useEffect, useRef, useState } from 'react';
import type { VersionKey } from '../../shared/version';
import type { CharacterData } from '../domain/character';
import { loadCharacterData } from '../data/loadCharacterData';

type CharacterDataCache = Partial<Record<VersionKey, CharacterData>>;

export function useCharacterDataCache() {
  const [cache, setCache] = useState<CharacterDataCache>({});
  const cacheRef = useRef<CharacterDataCache>({});

  useEffect(() => {
    cacheRef.current = cache;
  }, [cache]);

  const loadVersion = useCallback(async (version: VersionKey): Promise<CharacterData> => {
    const cached = cacheRef.current[version];
    if (cached) return cached;

    const data = await loadCharacterData(version);
    setCache((current) => {
      if (current[version]) {
        cacheRef.current = current;
        return current;
      }
      const next = { ...current, [version]: data };
      cacheRef.current = next;
      return next;
    });
    return data;
  }, []);

  const getCachedVersion = useCallback((version: VersionKey): CharacterData | null => {
    return cacheRef.current[version] ?? null;
  }, []);

  return { cache, loadVersion, getCachedVersion };
}
```

- [ ] **Step 2: Run existing tests that compile hooks and data loading**

Run:

```sh
pnpm exec vitest run src/data/loadCharacterData.test.ts src/App.test.tsx
```

Expected: App tests still FAIL for behavior, but TypeScript transform should not fail because of the new hook.

- [ ] **Step 3: Commit cache hook**

```sh
git add src/hooks/useCharacterDataCache.ts
git commit -m "feat(daoyuan): cache versioned data loads"
```

## Task 4: Split Page Version And Modal Version In App

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/App.test.tsx`

- [ ] **Step 1: Update App imports and local types**

In `src/App.tsx`, add imports:

```ts
import { VERSION_LABELS } from '../shared/version';
import { ModalVersionState } from './components/ModalVersionState';
import { findCharacterByName } from './domain/characterLookup';
import { useCharacterDataCache } from './hooks/useCharacterDataCache';
```

Keep the existing `DEFAULT_VERSION_KEY`, `normalizeVersionKey`, and `VersionKey` imports from `../shared/version`.

Add these types below `ShareLandingResolution`:

```ts
type ModalSelection = {
  name: string;
  version: VersionKey;
  shareLanding?: ShareLandingPayload;
};

type ModalStatus =
  | { kind: 'ready' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'unavailable'; message: string };
```

- [ ] **Step 2: Replace modal/page state**

In `App`, replace:

```ts
const [selected, setSelected] = useState<CharacterRecord | null>(null);
const [shareLanding, setShareLanding] = useState<ShareLandingPayload | null>(null);
```

with:

```ts
const [selected, setSelected] = useState<ModalSelection | null>(null);
const [modalError, setModalError] = useState('');
const { cache: dataCache, loadVersion } = useCharacterDataCache();
```

Keep `data` as the page data state. It represents the currently rendered page list.

- [ ] **Step 3: Replace the boot/data-loading effect**

Replace the existing effect that starts with `useEffect(() => { let cancelled = false; const params = readBootShareParams();` with:

```ts
useEffect(() => {
  let cancelled = false;
  const params = readBootShareParams();

  async function boot() {
    setError('');

    const landingResolution = await resolveShareLandingPayload(params);
    if (cancelled) return;

    const landingPayload = landingResolution.payload;
    const requestedVersion = landingPayload?.version ?? normalizeVersionKey(params.get('version'));
    const pageData = await loadVersion(version);
    if (cancelled) return;

    if (landingResolution.expired) {
      setShareToastMessage(SHARE_EXPIRED_TOAST);
    }

    setData(pageData);

    if (landingPayload) {
      const modalVersion = requestedVersion ?? version;
      const modalData = modalVersion === version ? pageData : await loadVersion(modalVersion);
      if (cancelled) return;

      const char = findCharacterByName(modalData, landingPayload.name);
      setSelected({
        name: char?.name ?? landingPayload.name,
        version: modalVersion,
        shareLanding: char && hasVisibleShareContent(landingPayload)
          ? { ...landingPayload, name: char.name }
          : undefined,
      });
    }

    clearBootShareParams();
  }

  boot().catch((reason: unknown) => {
    if (!cancelled) {
      const message = reason instanceof Error ? reason.message : '人物数据加载失败';
      if (!data) setError(message);
      else setShareToastMessage(message);
    }
  });

  return () => {
    cancelled = true;
  };
}, [data, loadVersion, version]);
```

This effect intentionally does not call `setData(null)` and does not call `setStoredVersion(requestedVersion)`.

- [ ] **Step 4: Add modal-version loading effect**

Add this effect after the boot effect:

```ts
useEffect(() => {
  if (!selected) return;
  if (dataCache[selected.version]) {
    setModalError('');
    return;
  }

  let cancelled = false;
  setModalError('');

  loadVersion(selected.version).catch((reason: unknown) => {
    if (!cancelled) {
      setModalError(reason instanceof Error ? reason.message : `无法加载 ${VERSION_LABELS[selected.version]} 版本`);
    }
  });

  return () => {
    cancelled = true;
  };
}, [dataCache, loadVersion, selected]);
```

- [ ] **Step 5: Replace modal handlers**

Replace `selectCharacter`, `closeModal`, and `changeVersion` with:

```ts
function selectCharacter(character: CharacterRecord) {
  setSelected({ name: character.name, version });
}

function closeModal() {
  setSelected(null);
  setModalError('');
}

function selectModalCharacter(character: CharacterRecord) {
  setSelected((current) => current ? { ...current, name: character.name, shareLanding: undefined } : { name: character.name, version });
}

function changeModalVersion(nextVersion: VersionKey) {
  setSelected((current) => current ? { ...current, version: nextVersion, shareLanding: undefined } : current);
}

function changeVersion(nextVersion: VersionKey) {
  if (nextVersion === version) return;
  setSelected(null);
  setModalError('');
  setStoredVersion(nextVersion);
}
```

- [ ] **Step 6: Derive modal data before render**

Add these derived values before the `if (error)` returns:

```ts
const modalData = selected ? (dataCache[selected.version] ?? null) : null;
const selectedCharacter = selected ? findCharacterByName(modalData, selected.name) : null;
const modalCharacters = modalData?.characters ?? [];
const modalFilteredCharacters = selected?.version === version ? filtered : modalCharacters;
const modalStatus: ModalStatus = selected
  ? modalError
    ? { kind: 'error', message: modalError }
    : !modalData
      ? { kind: 'loading' }
      : selectedCharacter
        ? { kind: 'ready' }
        : { kind: 'unavailable', message: '该人物在此版本不可用' }
  : { kind: 'ready' };
const modalShareLanding = selected?.shareLanding && selectedCharacter?.name === selected.shareLanding.name
  ? selected.shareLanding
  : undefined;
```

- [ ] **Step 7: Update CharacterModal render props**

Find the existing `CharacterModal` render and replace its props with this shape:

```tsx
{selected && (
  <Suspense fallback={null}>
    {selectedCharacter && modalStatus.kind === 'ready' ? (
      <CharacterModal
        character={selectedCharacter}
        allCharacters={modalCharacters}
        filteredCharacters={modalFilteredCharacters}
        version={selected.version}
        onVersionChange={changeModalVersion}
        onClose={closeModal}
        favoriteNames={favoriteNames}
        onToggleFavorite={toggleFavorite}
        onSelectCharacter={selectModalCharacter}
        shareLanding={modalShareLanding}
      />
    ) : (
      <ModalVersionState
        selectedName={selected.name}
        version={selected.version}
        status={modalStatus}
        onVersionChange={changeModalVersion}
        onClose={closeModal}
      />
    )}
  </Suspense>
)}
```

- [ ] **Step 8: Run App tests**

Run:

```sh
pnpm exec vitest run src/App.test.tsx
```

Expected: FAIL only with missing `ModalVersionState` and `CharacterModal` `onVersionChange` TypeScript/prop errors, plus missing modal UI behavior. The page-version/localStorage assertions should be structurally supported by `App`.

- [ ] **Step 9: Commit App state split**

```sh
git add src/App.tsx src/App.test.tsx src/hooks/useCharacterDataCache.ts
git commit -m "feat(daoyuan): split page and modal versions"
```

## Task 5: Modal Version Tag, Switcher, And States

**Files:**
- Create: `src/components/ModalVersionState.tsx`
- Modify: `src/components/FilterPanel.tsx`
- Modify: `src/components/CharacterModal.tsx`
- Modify: `src/App.test.tsx`

- [ ] **Step 1: Update VersionControl to accept a custom label**

In `src/components/FilterPanel.tsx`, replace `VersionControl` with:

```tsx
export function VersionControl({
  version,
  onVersionChange,
  label = '版本',
}: {
  version: VersionKey;
  onVersionChange: (value: VersionKey) => void;
  label?: string;
}) {
  const labelId = useId();
  const selectId = useId();

  return (
    <div className="image-version-control">
      <label className="control-heading" htmlFor={selectId} id={labelId}>
        <Image aria-hidden="true" />
        <span>{label}</span>
      </label>
      <Select
        value={version}
        onValueChange={(value) => {
          onVersionChange(value as VersionKey);
        }}
      >
        <SelectTrigger id={selectId} aria-labelledby={labelId} className="image-version-select" size="sm">
          <SelectValue>{VERSION_LABELS[version]}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {VERSION_SELECTOR_ORDER.map((item) => (
              <SelectItem key={item} value={item}>
                {VERSION_LABELS[item]}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}
```

- [ ] **Step 2: Update CharacterModal imports**

In `src/components/CharacterModal.tsx`, update imports:

```ts
import { ArrowLeft, ChevronLeft, ChevronRight, ChevronUp, MessageCircle, X } from 'lucide-react';
import { VERSION_LABELS, type VersionKey } from '../../shared/version';
import { VersionControl } from './FilterPanel';
```

- [ ] **Step 3: Update CharacterModal props**

Add `onVersionChange` to `CharacterModalProps`:

```ts
interface CharacterModalProps {
  character: CharacterRecord;
  allCharacters: CharacterRecord[];
  filteredCharacters: CharacterRecord[];
  version: VersionKey;
  onVersionChange: (value: VersionKey) => void;
  onClose: () => void;
  favoriteNames: Set<string>;
  onToggleFavorite: (name: string) => void;
  onSelectCharacter?: (character: CharacterRecord) => void;
  shareLanding?: ShareLandingPayload;
}
```

- [ ] **Step 4: Destructure onVersionChange**

Add `onVersionChange` to the `CharacterModal` destructuring:

```ts
export function CharacterModal({
  character: initialCharacter,
  allCharacters,
  filteredCharacters,
  version,
  onVersionChange,
  onClose,
  favoriteNames,
  onToggleFavorite,
  onSelectCharacter,
  shareLanding,
}: CharacterModalProps) {
```

- [ ] **Step 5: Add version controls to the ready modal**

Add this helper inside `CharacterModal`, before `renderCard`:

```tsx
function renderVersionControls() {
  return (
    <div className="modal-version-row">
      <span className="modal-version-tag">{VERSION_LABELS[version]}</span>
      <VersionControl version={version} onVersionChange={onVersionChange} label="详情版本" />
    </div>
  );
}
```

Inside the normal `renderCard` header, replace:

```tsx
<h2>{char.name}</h2>
<div className="modal-header-actions">
```

with:

```tsx
<div className="modal-title-stack">
  <h2>{char.name}</h2>
  {!isBg && renderVersionControls()}
</div>
<div className="modal-header-actions">
```

- [ ] **Step 6: Create modal state component**

Create `src/components/ModalVersionState.tsx`:

```tsx
import { useEffect, useRef } from 'react';
import { Image, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { VERSION_LABELS, type VersionKey } from '../../shared/version';
import { VersionControl } from './FilterPanel';

type ModalStatus =
  | { kind: 'ready' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'unavailable'; message: string };

interface ModalVersionStateProps {
  selectedName: string;
  version: VersionKey;
  status: ModalStatus;
  onVersionChange: (value: VersionKey) => void;
  onClose: () => void;
}

export function ModalVersionState({
  selectedName,
  version,
  status,
  onVersionChange,
  onClose,
}: ModalVersionStateProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const scrollY = window.scrollY;
    const previousBodyStyle = {
      overflow: document.body.style.overflow,
      position: document.body.style.position,
      top: document.body.style.top,
      width: document.body.style.width,
    };

    closeButtonRef.current?.focus();

    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = '100%';

    return () => {
      document.body.style.overflow = previousBodyStyle.overflow;
      document.body.style.position = previousBodyStyle.position;
      document.body.style.top = previousBodyStyle.top;
      document.body.style.width = previousBodyStyle.width;
      if (scrollY > 0) window.scrollTo(0, scrollY);
    };
  }, []);

  const message = status.kind === 'loading'
    ? `正在读取 ${VERSION_LABELS[version]} 版本...`
    : status.kind === 'ready'
      ? ''
      : status.message;

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <div className="modal-wrapper" onMouseDown={(event) => event.stopPropagation()}>
        <section
          ref={dialogRef}
          className="character-modal character-modal-state is-fg-card"
          role="dialog"
          aria-modal="true"
          aria-label={selectedName}
          tabIndex={0}
        >
          <div className="modal-content modal-content-state">
            <div className="modal-summary">
              <div className="modal-header">
                <div className="modal-title-stack">
                  <h2>{selectedName}</h2>
                  <div className="modal-version-row">
                    <span className="modal-version-tag">{VERSION_LABELS[version]}</span>
                    <VersionControl version={version} onVersionChange={onVersionChange} label="详情版本" />
                  </div>
                </div>
                <div className="modal-header-actions">
                  <Button ref={closeButtonRef} type="button" variant="ghost" size="icon" className="icon-button modal-close" aria-label="关闭详情" onClick={onClose}>
                    <X aria-hidden="true" className="size-5" />
                  </Button>
                </div>
              </div>
              <section className="modal-state" role="status" data-tone={status.kind === 'error' ? 'danger' : 'muted'}>
                <Image aria-hidden="true" />
                <p>{message}</p>
              </section>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
```

- [ ] **Step 7: Export ModalStatus type from App or duplicate it locally**

Keep the `ModalStatus` union duplicated in `App.tsx` and `ModalVersionState.tsx` for this small boundary. Do not create a shared type file unless another component needs it.

- [ ] **Step 8: Run App tests**

Run:

```sh
pnpm exec vitest run src/App.test.tsx
```

Expected: PASS.

- [ ] **Step 9: Commit modal UI behavior**

```sh
git add src/components/FilterPanel.tsx src/components/CharacterModal.tsx src/components/ModalVersionState.tsx src/App.test.tsx
git commit -m "feat(daoyuan): add modal version controls"
```

## Task 6: Responsive Modal Version Styles

**Files:**
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`

- [ ] **Step 1: Add failing style tests**

Add this test near the modal style tests in `src/styles.test.ts`:

```ts
it('styles modal version controls with responsive units', () => {
  expect(readRule('.modal-title-stack')).toContain('display: grid;');
  expect(readRule('.modal-title-stack')).toContain('gap: 0.5rem;');
  expect(readRule('.modal-version-row')).toContain('display: flex;');
  expect(readRule('.modal-version-row')).toContain('gap: 0.5rem;');
  expect(readRule('.modal-version-tag')).toContain('padding: 0.2rem 0.5rem;');
  expect(readRule('.modal-version-tag')).toContain('border-radius: 999rem;');
  expect(readRule('.modal-state')).toContain('min-height: 12rem;');

  const mobileMarker = '@media (max-width: 720px)';
  expect(readRuleAfter(mobileMarker, '.modal-version-row')).toContain('gap: 0.375rem;');
  expect(readRuleAfter(mobileMarker, '.modal-version-row .image-version-control')).toContain('padding: 0.375rem 0.5rem;');
});
```

- [ ] **Step 2: Run style test to verify it fails**

Run:

```sh
pnpm exec vitest run src/styles.test.ts
```

Expected: FAIL because the new selectors do not exist.

- [ ] **Step 3: Add desktop modal version styles**

Add these rules near the existing `.modal-header` styles in `src/styles.css`:

```css
.modal-title-stack {
  display: grid;
  gap: 0.5rem;
  min-width: 0;
}

.modal-title-stack h2 {
  margin: 0;
}

.modal-version-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
  min-width: 0;
}

.modal-version-tag {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 1.6rem;
  padding: 0.2rem 0.5rem;
  border: 0.0625rem solid rgba(211, 177, 99, 0.3);
  border-radius: 999rem;
  color: var(--gold-bright);
  background: rgba(200, 164, 90, 0.12);
  font-size: 0.78rem;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
}

.modal-version-row .image-version-control {
  min-height: 2rem;
  padding: 0.375rem 0.5rem;
  gap: 0.5rem;
}

.modal-version-row .control-heading {
  font-size: 0.76rem;
}

.modal-version-row .image-version-select {
  min-width: 4.5rem;
}

.character-modal-state {
  width: min(38rem, calc(100vw - 2rem));
  height: auto;
  min-height: 18rem;
}

.modal-content-state {
  min-height: 18rem;
}

.modal-state {
  display: grid;
  place-items: center;
  gap: 0.75rem;
  min-height: 12rem;
  padding: 1rem;
  border: 0.0625rem solid rgba(194, 163, 91, 0.2);
  border-radius: var(--radius);
  color: var(--text-muted);
  background: rgba(9, 12, 8, 0.42);
  text-align: center;
}

.modal-state svg {
  width: 1.5rem;
  height: 1.5rem;
  color: var(--gold);
}

.modal-state p {
  margin: 0;
}

.modal-state[data-tone="danger"] {
  color: #f0b2aa;
  border-color: rgba(208, 107, 97, 0.36);
}
```

- [ ] **Step 4: Add mobile modal version styles**

Inside the existing `@media (max-width: 720px)` block, add:

```css
  .modal-title-stack {
    gap: 0.375rem;
  }

  .modal-version-row {
    gap: 0.375rem;
  }

  .modal-version-row .image-version-control {
    min-height: 1.875rem;
    padding: 0.375rem 0.5rem;
  }

  .modal-version-row .control-heading span {
    display: none;
  }

  .character-modal-state {
    width: min(calc(100vw - 1.25rem), 23.75rem);
    min-width: min(calc(100vw - 1.25rem), 23.75rem);
    max-width: min(calc(100vw - 1.25rem), 23.75rem);
    min-height: min(60dvh, 28rem);
  }
```

- [ ] **Step 5: Run style tests**

Run:

```sh
pnpm exec vitest run src/styles.test.ts
```

Expected: PASS.

- [ ] **Step 6: Run App tests after style changes**

Run:

```sh
pnpm exec vitest run src/App.test.tsx
```

Expected: PASS.

- [ ] **Step 7: Commit styles**

```sh
git add src/styles.css src/styles.test.ts
git commit -m "style(daoyuan): style modal version controls"
```

## Task 7: Final Verification

**Files:**
- No new files.
- Verify all files changed by Tasks 1 through 6.

- [ ] **Step 1: Run focused frontend tests**

Run:

```sh
pnpm exec vitest run src/domain/characterLookup.test.ts src/data/loadCharacterData.test.ts src/App.test.tsx src/styles.test.ts
```

Expected: PASS.

- [ ] **Step 2: Run full test suite**

Run:

```sh
pnpm test
```

Expected: PASS.

- [ ] **Step 3: Run production build**

Run:

```sh
pnpm build
```

Expected: PASS. This also runs `pnpm build:data` through the existing build script.

- [ ] **Step 4: Inspect git diff**

Run:

```sh
git status --short
git diff --stat
git diff --check
```

Expected:

- `git status --short` shows only intended files from this plan if the previous tasks were not already committed.
- `git diff --check` prints no output and exits 0.

- [ ] **Step 5: Commit verification-only adjustments if needed**

If verification required small fixes, commit them:

```sh
git add src/domain/characterLookup.ts src/domain/characterLookup.test.ts src/hooks/useCharacterDataCache.ts src/App.tsx src/App.test.tsx src/components/CharacterModal.tsx src/components/ModalVersionState.tsx src/styles.css src/styles.test.ts
git commit -m "fix(daoyuan): stabilize modal version flow"
```

If no fixes were needed, do not create an empty commit.

## Self-Review Checklist

- Spec coverage: Tasks 2 through 5 cover page-localStorage separation, share modal version state, modal close reset, modal-only switching, and no full-page loading. Task 6 covers the AGENTS.md responsive unit requirement. Task 7 covers focused and full verification.
- Placeholder scan: The plan contains concrete code blocks, commands, expected outcomes, and commit commands for every task.
- Type consistency: The plan uses `VersionKey`, `CharacterData`, `CharacterRecord`, `ModalSelection`, and `ModalStatus` consistently across `App`, `CharacterModal`, and `ModalVersionState`.
