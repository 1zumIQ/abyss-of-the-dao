# Daoyuan Server Data Boundary Completion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the App Router RSC migration so runtime display data has exactly one in-project source, `src/gen/datasets`, and every version switch or cross-version landing goes through a server-rendered route boundary.

**Architecture:** The existing `/${version}` and `/${version}/characters/${name}` App Router routes remain the display data boundary. `GalleryClient` receives one server-provided `CharacterData` object, keeps only browser-local interaction state, and navigates instead of fetching another version. Canonical character detail paths are statically generated; alias detail paths are runtime redirect compatibility entries only. `pnpm build:data` writes only `src/gen/datasets`, while share and OG routes continue using server-side dataset helpers.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Jest, Testing Library, generated JSON imports, Vercel Route Handlers, Upstash Redis REST SDK.

---

## Current State

Already in place:

- `src/app/[version]/page.tsx` renders version pages from `src/server/character-data`.
- `src/app/[version]/characters/[name]/page.tsx` renders static character detail pages.
- `src/server/dataset.ts` and `src/server/character-data.ts` load `src/gen/datasets`.
- Ordinary share HTML already redirects to detail pages, and fragment shares land on version pages.

Remaining boundary violations:

- `scripts/build-data.ts` still writes `public/data/v49.json`, `v50.json`, and `v51.json`.
- `src/config/versions.ts` still exports `dataPathForVersion`.
- `src/App.tsx`, `src/data/loadCharacterData.ts`, and `src/hooks/useCharacterDataCache.ts` keep the old client fetch path alive.
- `src/components/GalleryClient.tsx` still calls `loadVersion()` for cross-version share modals and modal version changes.
- `src/App.test.tsx` still contains `/data/v*.json` fetch branches and assertions.
- `src/app/[version]/characters/[name]/page.tsx` still prebuilds alias redirect pages through `dynamicParams = false` plus `getAllCharacterRouteParams({ includeAliases: true })`.

## File Structure

Modify:

- `scripts/build-data.ts` - Stop writing `public/data`; delete stale `public/data` during generation.
- `scripts/build-data.integration.test.ts` - Assert generated dataset indexes directly and assert `public/data` is absent.
- `src/config/versions.ts` - Remove `dataPathForVersion`.
- `src/config/versions.test.ts` - Remove data-path expectations.
- `src/app/page.tsx` - Redirect root share queries to the concrete version in the query when present.
- `src/app/[version]/page.test.tsx` - Cover version-aware root redirect.
- `src/components/GalleryClient.tsx` - Remove client dataset cache, route cross-version share landings, and route modal version changes.
- `src/App.test.tsx` - Remove wrapper tests and all `/data/v*.json` mocks; assert route navigation replaces data fetch.
- `src/app/[version]/characters/[name]/page.tsx` - Generate static params for canonical names only; keep alias routes as runtime redirects.
- `src/app/[version]/characters/[name]/page.test.tsx` - Assert canonical-only static params, alias redirects, and canonical metadata URLs.
- `src/server/character-data.test.ts` - Assert route params exclude aliases by default and only include them when explicitly requested.
- `src/server/edge-safety.test.ts` - Guard runtime source files against the old client data path.

Create:

- `src/data-boundary.test.ts` - Repository-level runtime data-source guard.

Delete:

- `src/App.tsx`
- `src/data/loadCharacterData.ts`
- `src/data/loadCharacterData.test.ts`
- `src/hooks/useCharacterDataCache.ts`
- `public/data/v49.json`
- `public/data/v50.json`
- `public/data/v51.json`

---

### Task 1: Add Data-Boundary Regression Tests

**Files:**
- Create: `src/data-boundary.test.ts`
- Modify: `src/server/edge-safety.test.ts`

- [ ] **Step 1: Create a failing public artifact data-boundary test**

Create `src/data-boundary.test.ts`:

```ts
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

describe('runtime data boundary', () => {
  it('does not keep generated public data artifacts in the repository', () => {
    expect(existsSync(join(root, 'public/data'))).toBe(false);
  });
});
```

- [ ] **Step 2: Tighten server route data-path safety**

In `src/server/edge-safety.test.ts`, extend the existing `keeps server component data paths from self-fetching public JSON` test:

```ts
  it('keeps server component data paths from self-fetching public JSON', () => {
    for (const file of serverOnlyFiles) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source).not.toMatch(/fetch\s*\(/);
      expect(source).not.toMatch(/public\/data/);
      expect(source).not.toMatch(/data\/v(?:49|50|51)\.json/);
    }
  });
```

- [ ] **Step 3: Run data-boundary tests to verify they fail**

Run:

```bash
pnpm test --runInBand src/data-boundary.test.ts src/server/edge-safety.test.ts
```

Expected: `src/data-boundary.test.ts` FAILS because `public/data` exists.

- [ ] **Step 4: Leave the failing guard unstaged until Task 2 fixes it**

Run `git status --short` and confirm the only intended changes from this task are `src/data-boundary.test.ts` and `src/server/edge-safety.test.ts`.

---

### Task 2: Stop Generating `public/data`

**Files:**
- Modify: `scripts/build-data.ts`
- Modify: `scripts/build-data.integration.test.ts`
- Modify: `src/config/versions.ts`
- Modify: `src/config/versions.test.ts`
- Delete: `public/data/v49.json`
- Delete: `public/data/v50.json`
- Delete: `public/data/v51.json`
- Test: `scripts/build-data.integration.test.ts`
- Test: `src/config/versions.test.ts`
- Test: `src/data-boundary.test.ts`

- [ ] **Step 1: Update build-data integration expectations first**

In `scripts/build-data.integration.test.ts`, remove the `readFileSync` and `resolve` named imports:

```ts
import fs from 'node:fs';
import path from 'node:path';
```

Replace the generated artifact assertion block inside `it('writes dataset module artifacts and removes stale dataset character files', ...)` with:

```ts
      const publicDataPath = path.join(root, 'public/data');
      const datasetIndex = JSON.parse(fs.readFileSync(path.join(root, 'src/gen/datasets/v51/index.json'), 'utf8')) as {
        schemaVersion: number;
        sourceVersion: string;
        generatedAt: string;
        stats: ReturnType<typeof buildCharacterData>['stats'];
        characters: Array<{ id: number; name: string; aliases: string[] }>;
      };
      const linCharacterFile = JSON.parse(
        fs.readFileSync(path.join(root, 'src/gen/datasets/v51/characters/2.json'), 'utf8'),
      ) as {
        schemaVersion: number;
        sourceVersion: string;
        character: { id: number; name: string; aliases: string[]; image: string };
      };
      const manifest = fs.readFileSync(path.join(root, 'src/gen/datasets/manifest.ts'), 'utf8');

      expect(fs.existsSync(publicDataPath)).toBe(false);
      expect(datasetIndex.schemaVersion).toBe(1);
      expect(datasetIndex.sourceVersion).toBe('v51');
      expect(datasetIndex.stats.characterCount).toBe(datasetIndex.characters.length);
      expect(datasetIndex.characters.some((item) => item.name === '林若悠')).toBe(true);
      expect(linCharacterFile).toMatchObject({
        schemaVersion: 1,
        sourceVersion: 'v51',
        character: {
          name: '林若悠',
          aliases: ['玉灵宫圣女', '空明幻体'],
          image: expect.stringContaining('https://'),
        },
      });
      expect(fs.existsSync(staleCharacterPath)).toBe(false);

      const linEntry = datasetIndex.characters.find((item) => item.name === '林若悠');
      expect(linEntry).toEqual({
        id: linCharacterFile.character.id,
        name: '林若悠',
        aliases: ['玉灵宫圣女', '空明幻体'],
      });
      expect(manifest).toContain("v51: () => import('./v51/index.json')");
      expect(manifest).toContain(`${linEntry?.id}: () => import('./v51/characters/${linEntry?.id}.json')`);
```

- [ ] **Step 2: Run build-data integration test to verify it fails**

Run:

```bash
pnpm test --runInBand scripts/build-data.integration.test.ts
```

Expected: FAIL because `public/data` still exists after `pnpm build:data`.

- [ ] **Step 3: Remove public data output from the build script**

In `scripts/build-data.ts`, change the version import to remove `dataPathForVersion` and `VersionKey`:

```ts
import {
  CONCRETE_VERSION_KEYS,
  type ConcreteVersionKey,
} from '../src/config/versions';
```

Delete this function:

```ts
export function getOutputPathForVersion(version: VersionKey): string {
  return path.join(root, 'public', dataPathForVersion(version));
}
```

Delete this function:

```ts
function writeCharacterData(version: VersionKey, data: unknown) {
  writeJsonFile(getOutputPathForVersion(version), data);
}
```

Change `logDataSummary` to use `ConcreteVersionKey` and remove the public data log line:

```ts
function logDataSummary(version: ConcreteVersionKey, data: ReturnType<typeof buildCharacterData>, overlays: CharacterOverlayMap) {
  const missingRealm = data.characters.filter((item) => item.realmTier === '未知').map((item) => item.name);
  const missingGender = data.characters.filter((item) => item.gender === '未知').map((item) => item.name);
  const missingImage = data.characters.filter((item) => !item.image).map((item) => item.name);

  console.log(`[data:${version}] source entries: ${data.stats.sourceEntries}`);
  console.log(`[data:${version}] characters: ${data.stats.characterCount}`);
  console.log(`[data:${version}] excluded entries: ${data.stats.excludedEntries}`);
  console.log(`[data:${version}] images: ${data.stats.imageCount}`);
  console.log(`[data:${version}] overlay entries: ${Object.keys(overlays).length}`);
  console.log(`[data:${version}] missing gender (${missingGender.length}): ${missingGender.join('、') || 'none'}`);
  console.log(`[data:${version}] missing realm (${missingRealm.length}): ${missingRealm.join('、') || 'none'}`);
  console.log(`[data:${version}] missing image (${missingImage.length}): ${missingImage.join('、') || 'none'}`);
  console.log(`[dataset:${version}] wrote ${path.relative(root, getDatasetIndexOutputPathForVersion(version))}`);
}
```

Add this helper near `writeJsonFile`:

```ts
function removePublicDataArtifacts() {
  fs.rmSync(path.join(root, 'public', 'data'), { recursive: true, force: true });
}
```

Call it at the start of `main()` after `const datasets = ...`:

```ts
  const datasets = {} as Record<ConcreteVersionKey, ReturnType<typeof buildCharacterData>>;
  removePublicDataArtifacts();
```

Inside the version loop, delete:

```ts
    writeCharacterData(version, data);
```

- [ ] **Step 4: Remove the client data-path helper**

In `src/config/versions.ts`, delete:

```ts
export function dataPathForVersion(version: VersionKey): `data/${VersionKey}.json` {
  return `data/${version}.json`;
}
```

In `src/config/versions.test.ts`, remove `dataPathForVersion` from the import list and replace the data-path test with:

```ts
  it('maps concrete versions to themselves for compatibility helpers', () => {
    expect(resolveConcreteVersionKey('v49')).toBe('v49');
    expect(resolveConcreteVersionKey('v50')).toBe('v50');
    expect(resolveConcreteVersionKey('v51')).toBe('v51');
  });
```

- [ ] **Step 5: Remove existing public data artifacts**

Run:

```bash
git rm -r public/data
```

Expected: removes `public/data/v49.json`, `public/data/v50.json`, and `public/data/v51.json`.

- [ ] **Step 6: Regenerate data**

Run:

```bash
pnpm build:data
```

Expected: exits 0, rewrites `src/gen/datasets`, and leaves no `public/data` directory.

- [ ] **Step 7: Run focused tests**

Run:

```bash
pnpm test --runInBand scripts/build-data.integration.test.ts src/config/versions.test.ts src/data-boundary.test.ts
```

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add scripts/build-data.ts scripts/build-data.integration.test.ts src/config/versions.ts src/config/versions.test.ts src/gen/datasets src/data-boundary.test.ts src/server/edge-safety.test.ts
git add -u public/data
git commit -m "build(data): emit only server datasets"
```

---

### Task 3: Remove Client Data Fetching and Cross-Version Data Cache

**Files:**
- Modify: `src/components/GalleryClient.tsx`
- Modify: `src/App.test.tsx`
- Delete: `src/App.tsx`
- Delete: `src/data/loadCharacterData.ts`
- Delete: `src/data/loadCharacterData.test.ts`
- Delete: `src/hooks/useCharacterDataCache.ts`
- Test: `src/App.test.tsx`
- Test: `src/data-boundary.test.ts`

- [ ] **Step 1: Add the failing runtime source guard**

In `src/data-boundary.test.ts`, change the `node:fs` import and add the runtime source guard below the public artifact test:

```ts
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

function gitFiles(paths: string[]): string[] {
  const output = execFileSync('git', ['-C', root, 'ls-files', ...paths], {
    encoding: 'utf8',
  });
  return output.split('\n').filter(Boolean);
}
```

Add this test inside `describe('runtime data boundary', ...)`:

```ts
  it('keeps runtime source files away from client-side dataset fetch helpers', () => {
    const runtimeFiles = gitFiles(['src']).filter((file) => {
      if (file === 'src/data-boundary.test.ts') return false;
      if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) return false;
      return /\.(ts|tsx)$/.test(file);
    });

    for (const file of runtimeFiles) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source).not.toContain('loadCharacterData');
      expect(source).not.toContain('useCharacterDataCache');
      expect(source).not.toMatch(/data\/v(?:49|50|51)\.json/);
      expect(source).not.toContain('public/data');
    }
  });
```

Run:

```bash
pnpm test --runInBand src/data-boundary.test.ts
```

Expected: FAIL because runtime source files still reference `loadCharacterData` and `useCharacterDataCache`.

- [ ] **Step 2: Update the Next navigation mock in App tests**

In `src/App.test.tsx`, remove:

```ts
import { App } from './App';
```

Add a replace mock beside `pushMock`:

```ts
const pushMock = jest.fn();
const replaceMock = jest.fn();
```

Change the `next/navigation` mock to:

```ts
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
}));
```

In `beforeEach`, add:

```ts
    replaceMock.mockClear();
```

Replace the default fetch stub with one that rejects old data paths:

```ts
    stubGlobal(
      'fetch',
      jest.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.startsWith('/api/share?id=')) {
          throw new Error(`Unexpected share fetch without test override: ${url}`);
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );
```

- [ ] **Step 3: Delete wrapper tests that require client initial data fetch**

In `src/App.test.tsx`, delete these two tests completely:

```ts
it('shows loading and passes default wrapper data to the gallery', async () => {
  ...
});

it('shows wrapper error state when default data load fails', async () => {
  ...
});
```

- [ ] **Step 4: Replace cross-version share tests with route-boundary assertions**

In `src/App.test.tsx`, replace `it('opens a direct share in the shared version without changing the page default version', ...)` with:

```ts
  it('routes a direct share query to its requested version before opening modal data', async () => {
    window.history.pushState(
      {},
      '',
      '/v51?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9A%E7%A9%BA%E6%98%8E%E5%B9%BB%E4%BD%93',
    );

    renderGallery();

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith(
        '/v49?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9A%E7%A9%BA%E6%98%8E%E5%B9%BB%E4%BD%93',
      );
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/data\/v49\.json$/));
  });
```

Replace `it('returns ordinary modals to the page default version after closing a shared version modal', ...)` with:

```ts
  it('opens same-version direct share modals from server-provided page data', async () => {
    window.history.pushState(
      {},
      '',
      '/v49?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9A%E7%A9%BA%E6%98%8E%E5%B9%BB%E4%BD%93',
    );

    renderGallery({ initialData: mockV49Data, initialVersion: 'v49' });

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    expect(getVersionCombobox()).toHaveTextContent('4.9');
    expect(getModalVersionTag(dialog)).toHaveTextContent('4.9');
    expect(dialog).toHaveTextContent('4.9 林若悠设定');
    expect(fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/data\/v49\.json$/));
    expect(window.location.search).toBe('');
  });
```

- [ ] **Step 5: Update short-share tests to route mismatched payload versions**

In `src/App.test.tsx`, replace `it('opens a short fragment share by resolving the stored payload without exposing the message in the URL', ...)` with:

```ts
  it('routes a short fragment share to the stored payload version before opening modal data', async () => {
    window.history.pushState({}, '', '/v51?share=frag123xyz');
    jest.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/share?id=frag123xyz&format=json') {
        return new Response(
          JSON.stringify({
            name: '林若悠',
            version: 'v49',
            rev: 2,
            message: '这段很关键',
            fragment: '功法/能力：空明幻体',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderGallery();

    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/share?id=frag123xyz&format=json'));
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/v49?share=frag123xyz'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.location.href).not.toContain('这段很关键');
  });
```

Replace `it('does not re-resolve a short share while loading shared-version modal data', ...)` with:

```ts
  it('opens same-version short fragment shares without loading another dataset', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/v49?share=frag123xyz');
    jest.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/share?id=frag123xyz&format=json') {
        return new Response(
          JSON.stringify({
            name: '林若悠',
            version: 'v49',
            rev: 2,
            message: '这段很关键',
            fragment: '功法/能力：空明幻体',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderGallery({ initialData: mockV49Data, initialVersion: 'v49' });

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const sharedHighlight = dialog.querySelector('.c-shared-fragment-highlight');
    expect(sharedHighlight).not.toBeNull();
    expect(sharedHighlight).toHaveTextContent('功法/能力：空明幻体');
    expect(fetch).toHaveBeenCalledTimes(1);

    await user.click(within(sharedHighlight as HTMLElement).getByRole('button', { name: '查看分享评论' }));
    expect(await screen.findByRole('status')).toHaveTextContent('这段很关键');
  });
```

Delete these tests because cross-version modal preview is no longer a client-side feature:

```ts
it('does not reuse stale short share params after shared-version modal data fails', async () => {
  ...
});

it('does not open a stale shared modal when page version navigation starts during shared modal loading', async () => {
  ...
});

it('shows an in-modal unavailable state when the current character is missing in a modal version', async () => {
  ...
});

it('traps keyboard focus inside an in-modal version state', async () => {
  ...
});
```

- [ ] **Step 6: Replace modal cross-version preview test**

In `src/App.test.tsx`, replace `it('switches versions inside the modal without changing page version or local storage', ...)` with:

```ts
  it('navigates to the target character detail route when modal version changes', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(VERSION_KEY, JSON.stringify('v51'));

    renderGallery();

    const card = await screen.findByTestId('character-card-林若悠');
    await user.click(within(card).getByRole('link', { name: '查看 林若悠 详情' }));

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const modalVersion = within(dialog).getByRole('combobox', { name: '详情版本' });
    expect(modalVersion).toHaveTextContent('5.1');

    await user.click(modalVersion);
    await user.click(await screen.findByRole('option', { name: '5.0' }));

    expect(pushMock).toHaveBeenCalledWith('/v50/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/data\/v50\.json$/));
    expect(window.localStorage.getItem(VERSION_KEY)).toBe(JSON.stringify('v51'));
  });
```

- [ ] **Step 7: Refactor GalleryClient to consume one server dataset**

In `src/components/GalleryClient.tsx`, change the imports to remove the old cache and add `characterPath`:

```ts
import { characterPath, versionPath } from '../domain/characterRoute';
```

Delete these imports:

```ts
import { ModalVersionState } from './ModalVersionState';
import { useCharacterDataCache } from '../hooks/useCharacterDataCache';
import { VERSION_LABELS } from '../config/versions';
```

Replace the `ModalSelection` and remove `ModalStatus`:

```ts
type ModalSelection = {
  name: string;
  shareLanding?: ShareLandingPayload;
};
```

Inside `GalleryClient`, remove `data`, `dataRef`, `error`, `pendingVersionNavigationRef`, and `useCharacterDataCache` state. Use:

```ts
  const [selected, setSelected] = useState<ModalSelection | null>(null);
  const [modalError, setModalError] = useState('');
  const [shareToastMessage, setShareToastMessage] = useState('');
  const bootGenerationRef = useRef(0);

  const favoriteList = useMemo(() => sanitizeFavoriteList(storedFavoriteList), [storedFavoriteList]);
  const version = initialVersion;
  const data = initialData;
  const favoriteNames = useMemo(() => new Set(favoriteList), [favoriteList]);
```

Replace the stored-version synchronization effect with:

```ts
  useEffect(() => {
    if (storedVersion !== initialVersion) setStoredVersion(initialVersion);
  }, [initialVersion, setStoredVersion, storedVersion]);
```

Add this helper above the boot effect:

```ts
  function redirectShareToVersion(nextVersion: VersionKey, params: URLSearchParams) {
    const redirectParams = new URLSearchParams(params);
    router.replace(`${versionPath(nextVersion)}?${redirectParams.toString()}`);
  }
```

Replace the boot effect body with:

```ts
  useEffect(() => {
    let cancelled = false;
    const bootGeneration = ++bootGenerationRef.current;
    const params = readBootShareParams();
    const isStaleBoot = () => cancelled || bootGeneration !== bootGenerationRef.current;

    async function boot() {
      const landingResolution = await resolveShareLandingPayload(params);
      if (isStaleBoot()) return;
      if (landingResolution.retryable) {
        clearBootShareParams({ clearUrl: false });
        return;
      }

      const landingPayload = landingResolution.payload;
      const requestedVersion = landingPayload?.version ?? normalizeVersionKey(params.get('version'));
      if (requestedVersion && requestedVersion !== version) {
        redirectShareToVersion(requestedVersion, params);
        return;
      }

      clearBootShareParams({ clearUrl: true });

      if (landingResolution.expired) {
        setShareToastMessage(SHARE_EXPIRED_TOAST);
      }

      if (landingPayload) {
        const char = findCharacterByName(data, landingPayload.name);
        if (!char) {
          setShareToastMessage('该人物在此版本不可用');
          return;
        }

        setSelected({
          name: char.name,
          shareLanding: hasVisibleShareContent(landingPayload)
            ? { ...landingPayload, name: char.name, version }
            : undefined,
        });
      }
    }

    boot().catch((reason: unknown) => {
      if (!isStaleBoot()) {
        setShareToastMessage(reason instanceof Error ? reason.message : '分享链接读取失败');
        clearBootShareParams({ clearUrl: true });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [data, router, version]);
```

Replace modal selection handlers with:

```ts
  function selectCharacter(character: CharacterRecord) {
    setModalError('');
    setSelected({ name: character.name });
  }

  function selectModalCharacter(character: CharacterRecord) {
    setModalError('');
    setSelected((current) => current ? { ...current, name: character.name, shareLanding: undefined } : { name: character.name });
  }

  function changeModalVersion(nextVersion: VersionKey) {
    if (!selected || nextVersion === version) return;
    setModalError('');
    router.push(characterPath(nextVersion, selected.name));
  }
```

Replace modal derivation with:

```ts
  const selectedCharacter = selected ? findCharacterByName(data, selected.name) : null;
  const modalCharacters = data.characters;
  const modalFilteredCharacters = filtered;
  const modalShareLanding = selected?.shareLanding && selectedCharacter?.name === selected.shareLanding.name
    ? selected.shareLanding
    : undefined;
```

Replace the error/loading early returns with no early return; `data` is always present because it is a required prop.

Replace the modal render block with:

```tsx
      {selected && selectedCharacter && (
        <Suspense fallback={null}>
          <CharacterModal
            character={selectedCharacter}
            allCharacters={modalCharacters}
            filteredCharacters={modalFilteredCharacters}
            version={version}
            onVersionChange={changeModalVersion}
            onClose={closeModal}
            favoriteNames={favoriteNames}
            onToggleFavorite={toggleFavorite}
            onSelectCharacter={selectModalCharacter}
            shareLanding={modalShareLanding}
          />
        </Suspense>
      )}
```

- [ ] **Step 8: Delete obsolete client data modules**

Run:

```bash
git rm src/App.tsx src/data/loadCharacterData.ts src/data/loadCharacterData.test.ts src/hooks/useCharacterDataCache.ts
```

- [ ] **Step 9: Run focused tests**

Run:

```bash
pnpm test --runInBand src/App.test.tsx src/data-boundary.test.ts
```

Expected: PASS.

- [ ] **Step 10: Run typecheck**

Run:

```bash
pnpm exec tsc -b
```

Expected: PASS.

- [ ] **Step 11: Commit**

```bash
git add src/components/GalleryClient.tsx src/App.test.tsx src/data-boundary.test.ts
git commit -m "refactor(app): remove client data loader"
```

---

### Task 4: Route Root Share Queries to the Requested Version

**Files:**
- Modify: `src/app/page.tsx`
- Modify: `src/app/[version]/page.test.tsx`
- Test: `src/app/[version]/page.test.tsx`

- [ ] **Step 1: Write failing root redirect tests**

In `src/app/[version]/page.test.tsx`, replace the root share query test with:

```ts
  it('redirects root share queries to their concrete requested version', async () => {
    await expectRootRedirect(
      { searchParams: Promise.resolve({ name: '林若悠', version: 'v49', message: 'A+B' }) },
      '/v49?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&message=A%2BB',
    );
  });
```

Add this test after it:

```ts
  it('falls back to the default version when root query version is invalid', async () => {
    await expectRootRedirect(
      { searchParams: Promise.resolve({ name: '林若悠', version: 'latest' }) },
      '/v51?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=latest',
    );
  });
```

- [ ] **Step 2: Run root route tests to verify they fail**

Run:

```bash
pnpm test --runInBand 'src/app/[version]/page.test.tsx'
```

Expected: FAIL because root currently always redirects to `/v51` when query params exist.

- [ ] **Step 3: Use the query version when root redirects**

In `src/app/page.tsx`, import `normalizeVersionKey`:

```ts
import { DEFAULT_VERSION_KEY, normalizeVersionKey } from '../config/versions';
```

Add this helper after `serializeSearchParams`:

```ts
function firstSearchParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
```

Replace the page function with:

```ts
export default async function Page({ searchParams }: PageProps = {}) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const requestedVersion = normalizeVersionKey(firstSearchParam(resolvedSearchParams?.version));
  const targetPath = versionPath(requestedVersion ?? DEFAULT_VERSION_KEY);
  const query = serializeSearchParams(resolvedSearchParams);

  redirect(query ? `${targetPath}?${query}` : targetPath);
}
```

- [ ] **Step 4: Run root route tests**

Run:

```bash
pnpm test --runInBand 'src/app/[version]/page.test.tsx'
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/page.tsx 'src/app/[version]/page.test.tsx'
git commit -m "fix(routes): preserve share version redirects"
```

---

### Task 5: Make Alias Detail Routes Dynamic Redirects

**Files:**
- Modify: `src/app/[version]/characters/[name]/page.tsx`
- Modify: `src/app/[version]/characters/[name]/page.test.tsx`
- Modify: `src/server/character-data.test.ts`
- Test: `src/app/[version]/characters/[name]/page.test.tsx`
- Test: `src/server/character-data.test.ts`

- [ ] **Step 1: Write failing route generation tests**

In `src/app/[version]/characters/[name]/page.test.tsx`, add these imports above the Testing Library import:

```ts
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
```

Add this constant after the Next navigation mock:

```ts
const root = resolve(import.meta.dirname, '../../../../..');
```

Replace the static params test with:

```ts
  it('generates static params for canonical character names only', async () => {
    const params = await generateStaticParams();

    expect(params).toContainEqual({ version: 'v51', name: '林若悠' });
    expect(params).not.toContainEqual({ version: 'v51', name: '玉灵宫圣女' });
  });
```

Add this source-level guard after the static params test:

```ts
  it('keeps alias routes out of static generation', () => {
    const source = readFileSync(join(root, 'src/app/[version]/characters/[name]/page.tsx'), 'utf8');

    expect(source).not.toContain('dynamicParams = false');
    expect(source).not.toContain('includeAliases: true');
  });
```

Add this metadata regression after `generates metadata for canonical character pages`:

```ts
  it('canonicalizes alias metadata URLs without exposing alias paths', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v51', name: '玉灵宫圣女' }) });

    expect(metadata.alternates?.canonical).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.openGraph?.url).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.openGraph?.images).toEqual([
      expect.objectContaining({
        url: '/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v51',
        alt: '林若悠 - 《道渊》人物小全',
      }),
    ]);
  });
```

- [ ] **Step 2: Guard route param helper defaults**

In `src/server/character-data.test.ts`, replace `it('generates unique static params for every version and character name', ...)` with:

```ts
  it('generates unique static params for canonical character names only by default', async () => {
    const params = await getAllCharacterRouteParams();
    const keys = params.map((item) => `${item.version}:${item.name}`);

    expect(new Set(params.map((item) => item.version))).toEqual(new Set(CONCRETE_VERSION_KEYS));
    expect(params).toContainEqual({ version: 'v51', name: '林若悠' });
    expect(params).not.toContainEqual({ version: 'v51', name: '玉灵宫圣女' });
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('enumerates alias route params only when explicitly requested', async () => {
    await expect(getAllCharacterRouteParams({ includeAliases: true })).resolves.toContainEqual({
      version: 'v51',
      name: '玉灵宫圣女',
    });
  });
```

- [ ] **Step 3: Run focused tests to verify the page test fails**

Run:

```bash
pnpm test --runInBand 'src/app/[version]/characters/[name]/page.test.tsx' src/server/character-data.test.ts
```

Expected: the page route test FAILS because `generateStaticParams()` still includes `玉灵宫圣女` and the page still exports `dynamicParams = false`.

- [ ] **Step 4: Change the detail route static/dynamic boundary**

In `src/app/[version]/characters/[name]/page.tsx`, delete:

```ts
export const dynamicParams = false;
```

Change `generateStaticParams()` to:

```ts
export async function generateStaticParams() {
  return getAllCharacterRouteParams();
}
```

Change the redirect guard to make alias matches explicit:

```ts
  if (resolution.matchedBy === 'alias' || !isCanonicalRouteName(rawName, resolution.canonicalName)) {
    redirect(characterPath(version, resolution.canonicalName));
  }
```

Do not add `dynamicParams = true`; the App Router default is the intended behavior.

- [ ] **Step 5: Audit internal canonical link generation**

Run:

```bash
! rg -n "dynamicParams = false|includeAliases: true" 'src/app/[version]/characters/[name]/page.tsx'
! rg -n "characterPath\\([^\\n]*(alias|rawName|decodedName)" src/app src/components src/server
```

Expected: both commands produce no matches. Existing internal links should continue to pass canonical names, such as `character.name` or `resolution.canonicalName`, into `characterPath()`. Client-only modal text links may resolve aliases for in-modal navigation, but they must not generate route hrefs from alias text.

- [ ] **Step 6: Run focused tests**

Run:

```bash
pnpm test --runInBand 'src/app/[version]/characters/[name]/page.test.tsx' src/server/character-data.test.ts src/server/share-route.test.ts src/App.test.tsx
```

Expected: PASS. The share and app tests confirm ordinary internal/share links still use canonical detail URLs, so normal site traffic does not consume dynamic alias redirect capacity.

- [ ] **Step 7: Commit**

```bash
git add 'src/app/[version]/characters/[name]/page.tsx' 'src/app/[version]/characters/[name]/page.test.tsx' src/server/character-data.test.ts
git commit -m "perf(routes): redirect aliases dynamically"
```

---

### Task 6: Final Source-Boundary Cleanup

**Files:**
- Modify: `src/server/edge-safety.test.ts`
- Test: `src/data-boundary.test.ts`
- Test: `src/server/edge-safety.test.ts`

- [ ] **Step 1: Search for old data path references**

Run:

```bash
rg -n "loadCharacterData|useCharacterDataCache|dataPathForVersion|public/data|data/v(49|50|51)\\.json|/data/v" src scripts public docs/superpowers/plans/2026-06-13-daoyuan-app-router-rsc-migration.md
```

Expected output may contain:

- This plan file.
- Tests that intentionally assert forbidden patterns are absent.
- No runtime source file references.

- [ ] **Step 2: Strengthen edge safety against accidental client data APIs**

In `src/server/edge-safety.test.ts`, add this test:

```ts
  it('does not add app dataset API routes for client data loading', () => {
    const appFiles = readFileSync(join(root, 'src/app/page.tsx'), 'utf8');
    expect(appFiles).not.toContain('/api/datasets');
    expect(readFileSync(join(root, 'src/app/[version]/page.tsx'), 'utf8')).not.toContain('/api/datasets');
    expect(readFileSync(join(root, 'src/components/GalleryClient.tsx'), 'utf8')).not.toContain('/api/datasets');
  });
```

- [ ] **Step 3: Run boundary tests**

Run:

```bash
pnpm test --runInBand src/data-boundary.test.ts src/server/edge-safety.test.ts
```

Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/server/edge-safety.test.ts
git commit -m "test(data): prevent client dataset APIs"
```

---

### Task 7: Full Verification and Browser Smoke

**Files:**
- Modify only files needed to fix failures found by the commands below.

- [ ] **Step 1: Run full local verification**

Run:

```bash
pnpm build:data
pnpm test --runInBand
pnpm exec tsc -b
pnpm lint
pnpm build
```

Expected: all commands PASS, and `public/data` remains absent after `pnpm build:data`.

- [ ] **Step 2: Run Vercel build**

Run:

```bash
pnpm exec vercel build --no-color
```

Expected: PASS.

- [ ] **Step 3: Check whether port 3000 already serves this project**

Run:

```bash
curl -I --max-time 2 http://127.0.0.1:3000/v51 || true
```

Expected if already running: HTTP headers from the local app. Expected if not running: curl connection failure.

- [ ] **Step 4: Start local Vercel dev when Step 3 does not return app headers**

If Step 3 did not return app headers, run:

```bash
pnpm exec vercel dev --listen 3000
```

Expected: Vercel dev server starts on port `3000`. Keep this session open until browser checks finish.

- [ ] **Step 5: Browser-smoke core routes**

Open and verify:

```txt
http://127.0.0.1:3000/
http://127.0.0.1:3000/v51
http://127.0.0.1:3000/v50
http://127.0.0.1:3000/v49
http://127.0.0.1:3000/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0
http://127.0.0.1:3000/v51/characters/%E7%8E%89%E7%81%B5%E5%AE%AB%E5%9C%A3%E5%A5%B3
```

Expected:

- `/` redirects to `/v51`.
- Each version page renders the gallery.
- The detail page renders 林若悠 with version `5.1`.
- The alias detail URL redirects to `/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0`.
- Browser console has no application errors.

- [ ] **Step 6: Browser-smoke data-boundary interactions**

On `/v51`:

- Search `阵天宗`; expected only matching characters remain.
- Toggle a favorite; expected favorite state updates and persists across reload.
- Change page version to `4.9`; expected URL becomes `/v49`, and the new page renders 4.9 data.
- Open 林若悠 card; expected modal opens from current page data.
- Inside the modal choose `5.0`; expected navigation goes to `/v50/characters/%E6%9E%97%E8%8B%A5%E6%82%A0`.
- Verify Network panel has no `data/v49.json`, `data/v50.json`, or `data/v51.json` request.
- Inspect rendered character detail links; expected internal hrefs use canonical names, not alias paths.

- [ ] **Step 7: Browser-smoke share and OG**

Verify:

```txt
http://127.0.0.1:3000/share?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v51
http://127.0.0.1:3000/share?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9A%E7%A9%BA%E6%98%8E%E5%B9%BB%E4%BD%93
http://127.0.0.1:3000/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v51
```

Expected:

- Ordinary direct share lands on `/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0`.
- Fragment direct share lands on `/v49?...` and opens contextual modal using server-provided v49 page data.
- OG route returns `200` with `image/png`.

- [ ] **Step 8: Browser-smoke mobile modal**

Use viewport `390x844` on `/v51`:

- Open 林若悠 modal.
- Expected modal width and height use responsive units.
- Expected summary cards remain visible.
- Expected no overlapping text or controls.

- [ ] **Step 9: Commit verification fixes**

If verification reveals a failure, return to the task that introduced the failing behavior, repair that task, repeat Task 7 from Step 1, and then commit the repaired task with that task's commit command. Do not create a Task 7 commit when verification passes without code changes.

---

## Final Checklist

- [ ] `pnpm build:data`
- [ ] `pnpm test --runInBand`
- [ ] `pnpm exec tsc -b`
- [ ] `pnpm lint`
- [ ] `pnpm build`
- [ ] `pnpm exec vercel build --no-color`
- [ ] `test ! -e public/data`
- [ ] `rg -n "loadCharacterData|useCharacterDataCache|dataPathForVersion|data/v(49|50|51)\\.json|/data/v" src scripts public`
- [ ] `! rg -n "dynamicParams = false|includeAliases: true" 'src/app/[version]/characters/[name]/page.tsx'`
- [ ] `! rg -n "characterPath\\([^\\n]*(alias|rawName|decodedName)" src/app src/components src/server`
- [ ] Browser smoke for `/`, `/v51`, `/v50`, `/v49`, and `/v51/characters/林若悠`
- [ ] Browser smoke for `/v51/characters/玉灵宫圣女` redirects to `/v51/characters/林若悠`
- [ ] Browser smoke confirms no `data/v*.json` requests during page version changes or modal version changes.
- [ ] Browser smoke for ordinary share, fragment share, and `/api/og`
- [ ] Mobile viewport `390x844` modal check

## Spec Coverage Map

- Single source under `src/gen/datasets`: Tasks 1, 2, 3, and 6.
- No `public/data` generated or committed: Task 2.
- No client-side display-data fetch: Tasks 1, 3, and 6.
- Version page data through Server Components: already implemented; Tasks 3 and 7 verify no fallback client fetch remains.
- Version switching through route navigation: Tasks 3, 4, and 7.
- Modal cross-version change through detail route navigation: Task 3.
- Alias detail routes are runtime redirects, not SSG pages: Task 5.
- Internal server-generated character links use canonical names: Tasks 3, 5, and 7.
- Fragment/message share context without cross-version client data load: Tasks 3, 4, and 7.
- Strict concrete-version model and no runtime `latest`: existing tests stay in force; Task 4 preserves invalid-version fallback behavior at root.
- Edge and server route safety: Tasks 1, 6, and 7.
- Responsive/mobile modal constraints: Task 7.
