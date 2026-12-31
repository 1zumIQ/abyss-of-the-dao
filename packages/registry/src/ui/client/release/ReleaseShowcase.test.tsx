/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import * as Effect from 'effect/Effect';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createEmbedCloseMessage,
  createEmbedErrorMessage,
  createEmbedReadyMessage,
  encodeDaoyuanEmbedMessage,
  type DaoyuanEmbedMessage,
} from '@daoyuan/embed/protocol/messages';
import { modalMessages } from '@daoyuan/modal/messages';
import { workshopModalEntryEmbedPath } from '@daoyuan/content/workshop-identity';
import type { ConsumerRegistryActions } from '@daoyuan/registry/action-slots';
import {
  readReleaseBrowseView,
  releaseBrowseCodec,
  type ConsumerReleaseContentV1,
  type ConsumerReleaseEntryDetail,
  type ReleaseBrowseView,
  type ReleaseBrowseIdentity,
  type ConsumerReleaseContentViewV1,
} from '@daoyuan/registry/domain/release-browse';
import { uiMessages } from '@daoyuan/ui/messages';
import { entryKindLabel } from '@daoyuan/release-presentation/domain/entry-kinds';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';
import { registryMessages } from '@daoyuan/registry/messages';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

import { ConsumerRegistryActionsContext } from '../ConsumerRegistryActionsContext';
import { ReleaseShowcase } from './ReleaseShowcase';

/** Counts the child lifetimes the controller opens and closes; the lifetimes behave as they do in production. */
const lifetimes = vi.hoisted(() => ({ opened: 0, closed: 0 }));
vi.mock('@daoyuan/effect-kit/lifetime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@daoyuan/effect-kit/lifetime')>();
  type Lifetime = ReturnType<typeof actual.createLifetime>;
  const counted = (lifetime: Lifetime, child: boolean): Lifetime => new Proxy(lifetime, {
    get(target, key) {
      if (key === 'child') {
        return () => {
          lifetimes.opened += 1;
          return counted(target.child(), true);
        };
      }
      if (key === 'close' && child) {
        return () => {
          if (!target.closed) lifetimes.closed += 1;
          target.close();
        };
      }
      return Reflect.get(target, key) as unknown;
    },
  });
  return { ...actual, createLifetime: (...args: Parameters<typeof actual.createLifetime>) => counted(actual.createLifetime(...args), false) };
});

/** Failed downloads of the Tavern entry dialog still to come. */
const inlineDialog = vi.hoisted(() => ({ failures: 0 }));
vi.mock('../release-dialog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../release-dialog')>();
  return {
    releaseDialog: <Module,>(operation: Parameters<typeof actual.releaseDialog>[0], load: () => Promise<Module>) => (
      actual.releaseDialog(operation, async () => {
        if (operation === 'read_entry_preview' && inlineDialog.failures > 0) {
          inlineDialog.failures -= 1;
          throw new Error('Chunk unavailable');
        }
        return load();
      })
    ),
  };
});

// Shiki colours the code some time after it shows, which plain code does not wait for.
vi.mock('@daoyuan/ui/code-block-highlighter', () => ({ highlightCodeTokens: () => Effect.never }));

const t = (key: keyof typeof registryMessages.en, parameters?: MessageParameters) => (
  translate(registryMessages, 'en', key, parameters)
);
const modalT = (key: keyof typeof modalMessages.en) => translate(modalMessages, 'en', key);
const NEXT_PAGE = translate(workshopShellMessages, 'en', 'pagerlabels.nextPage');

const packageId = 'dlc:daoyuan.consumer_content';
const version = '1.0.0';

type ContentView = Exclude<ConsumerReleaseContentViewV1, { kind: 'overview' | 'search' }>;
type ContentResult = ReleaseBrowseView;
type InventoryEntry = ConsumerReleaseContentV1['entries']['items'][number];
type EntryKind = InventoryEntry['kind'];
type OpeningPreset = Extract<ConsumerReleaseEntryDetail, { presentation: 'opening-preset' }>['preset'];

const entryId = (ordinal: number) => (
  `entry_018f0000-0000-7000-8000-${String(ordinal).padStart(12, '0')}`
);

function entry(ordinal: number, kind: EntryKind = 'regex'): InventoryEntry {
  return { entryId: entryId(ordinal), kind, operation: 'add', ordinal, defaultEnabled: true, label: `Entry ${ordinal}` };
}

const coreTarget = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.workshop_character_injection' };
const replacementPatch = [{ op: 'replace', path: '/findRegex', value: '/patched/gi' }] as const;

/** A change to an existing entry: no slot or switch, named by its target. */
function replacement(
  ordinal: number,
  kind: EntryKind = 'regex',
  target: Readonly<{ packageId: string; entryId: string }> = coreTarget,
): InventoryEntry {
  return { entryId: entryId(ordinal), kind, operation: 'replace', target, label: target.entryId };
}

function asset(ordinal: number) {
  const sha256 = ordinal.toString(16).padStart(64, '0');
  return {
    assetId: `asset_018f0000-0000-7000-8000-${String(ordinal).padStart(12, '0')}`,
    label: `Asset ${ordinal}`,
    path: `assets/image-${ordinal}.webp`,
    blobId: `sha256:${sha256}`,
    sha256,
    mimeType: 'image/webp' as const,
    width: 64,
    height: 96,
    byteLength: 128,
    url: `https://workshop-content.example/assets/image-${ordinal}.webp`,
  };
}

function style(ordinal: number) {
  return { path: `assets/style-${String(ordinal).padStart(3, '0')}.css`, ordinal, byteLength: 65_536 + ordinal };
}

const regexScriptName = 'Complete structured settings';
const regexContent = {
  id: '00000000-0000-4000-8000-000000000001',
  scriptName: regexScriptName,
  disabled: false,
  runOnEdit: false,
  findRegex: '/consumer/gi',
  trimStrings: [],
  replaceString: 'verified body',
  placement: [1, 2],
  substituteRegex: 0,
  minDepth: 0,
  maxDepth: 9,
  markdownOnly: true,
  promptOnly: false,
} as const;
const styleSource = '.consumer { color: red; }';

/** The release behind the fake: 81 entries, 51 images and 81 styles, one page past each overview. */
type Inventory = Readonly<{
  entries: readonly InventoryEntry[];
  assets: readonly ReturnType<typeof asset>[];
  styles: readonly ReturnType<typeof style>[];
  presets: ReadonlyMap<string, OpeningPreset>;
}>;

const PAGE_ITEMS = { entries: 80, assets: 50, styles: 80 } as const;

function inventory(overrides: Partial<Inventory> = {}): Inventory {
  return {
    entries: Array.from({ length: 81 }, (_, ordinal) => entry(ordinal)),
    assets: Array.from({ length: 51 }, (_, ordinal) => asset(ordinal)),
    styles: Array.from({ length: 81 }, (_, ordinal) => style(ordinal)),
    presets: new Map(),
    ...overrides,
  };
}

const readmeHeading = (releaseVersion: string) => `README for ${releaseVersion}`;

function page<Item>(items: readonly Item[], offset: number, size: number) {
  const end = offset + size;
  return { offset, items: items.slice(offset, end), totalCount: items.length, nextOffset: end < items.length ? end : null };
}

function overviewOf(
  release: Inventory,
  releaseVersion: string,
): ConsumerReleaseContentV1 {
  return {
    readme: {
      preview: `# ${readmeHeading(releaseVersion)}`,
      totalByteLength: new TextEncoder().encode(`# ${readmeHeading(releaseVersion)}`).byteLength,
      truncated: false,
      allowedImageUrls: [],
    },
    entries: page(release.entries, 0, PAGE_ITEMS.entries),
    assets: page(release.assets, 0, PAGE_ITEMS.assets),
    styles: page(release.styles, 0, PAGE_ITEMS.styles),
    openingPresets: [...release.presets].map(([entryId, { displayName, scope }]) => ({ entryId, displayName, scope })),
  };
}

function entryDetailOf(release: Inventory, view: Extract<ContentView, { kind: 'entry-detail' }>): ConsumerReleaseEntryDetail {
  const preset = release.presets.get(view.entryId);
  if (preset) return { entryId: view.entryId, presentation: 'opening-preset', preset };
  const item = release.entries.find((candidate) => candidate.entryId === view.entryId)!;
  const { entryId } = view;
  if (item.operation === 'replace') {
    return { entryId, presentation: 'entry', entry: { type: item.kind, operation: 'replace', target: item.target, patch: [...replacementPatch] } };
  }
  // Entries of the other kinds open as a Regex under their own label.
  const scriptName = item.kind === 'regex' ? regexScriptName : item.label;
  return {
    entryId,
    presentation: 'entry',
    entry: { type: 'regex', operation: 'add', defaultEnabled: true, content: { ...regexContent, scriptName, placement: [...regexContent.placement], trimStrings: [] } },
  };
}

function answer(release: Inventory, view: ContentView): ContentResult {
  switch (view.kind) {
    case 'entries':
      return { kind: 'entries', projection: { ...page(release.entries, view.offset, PAGE_ITEMS.entries) } };
    case 'assets':
      return { kind: 'assets', projection: { ...page(release.assets, view.offset, PAGE_ITEMS.assets) } };
    case 'styles':
      return { kind: 'styles', projection: { ...page(release.styles, view.offset, PAGE_ITEMS.styles) } };
    case 'entry-detail':
      return { kind: 'entry-detail', projection: entryDetailOf(release, view) };
    case 'style-detail':
      return { kind: 'style-detail', projection: { path: view.path, css: styleSource } };
    case 'readme':
      throw new Error('The fixture README fits its preview');
  }
}

type Held<Value> = { signal: AbortSignal | undefined; resolve(value?: Value): void };
type HeldView = Held<ContentResult> & { view: ContentView };
type HeldOpen = Held<ConsumerReleaseContentV1> & { version: string };

/**
 * In-memory release content service. Views it holds stay in flight until a test settles them, so a test can
 * observe pending and cancelled reads.
 */
function createReleaseContent(release: Inventory = inventory()) {
  const heldKinds = new Set<ContentView['kind']>();
  const heldViews: HeldView[] = [];
  const heldOpens: HeldOpen[] = [];
  const state = {
    availability: 'available' as ReleaseBrowseIdentity['availability'],
    expired: false,
    holdOpens: false,
    openFailures: [] as Error[],
    viewFailure: null as Error | null,
  };
  function identity(releaseVersion: string): ReleaseBrowseIdentity {
    return { packageId, version: releaseVersion, availability: state.availability, documentSha256: 'a'.repeat(64) };
  }
  const request = vi.fn(async (path: string, options: RequestInit) => {
    const url = new URL(path, 'https://workshop.example');
    const releaseVersion = url.pathname.split('/').at(-2)!;
    const pinned = identity(releaseVersion);
    const view = readReleaseBrowseView(url, pinned);
    if (!view || view.kind === 'search') throw new Error('Unexpected browse request');
    const signal = options.signal ?? undefined;
    let result: ContentResult;
    if (view.kind === 'overview') {
      const failure = state.openFailures.shift();
      if (failure) throw failure;
      const overview = overviewOf(release, releaseVersion);
      const projection = state.holdOpens ? await new Promise<ConsumerReleaseContentV1>((resolve) => {
        heldOpens.push({ version: releaseVersion, signal, resolve: (value) => resolve(value ?? overview) });
      }) : overview;
      result = { kind: 'overview', projection };
    } else {
      if (state.viewFailure) throw state.viewFailure;
      result = heldKinds.has(view.kind) ? await new Promise<ContentResult>((resolve) => {
        heldViews.push({ view, signal, resolve: (value) => resolve(value ?? answer(release, view)) });
      }) : answer(release, view);
    }
    return Response.json(releaseBrowseCodec.encode({ ...pinned, view: result }));
  });
  return Object.assign(state, {
    identity,
    request,
    firstPage: (releaseVersion: string) => releaseBrowseCodec.encode({
      ...identity(releaseVersion), view: { kind: 'overview', projection: overviewOf(release, releaseVersion) },
    }),
    heldOpens,
    hold(kind: ContentView['kind']): void { heldKinds.add(kind); },
    /** The latest held read of a view kind. */
    heldView(kind: ContentView['kind']): HeldView | undefined {
      return [...heldViews].reverse().find((request) => request.view.kind === kind);
    },
  });
}

let content: ReturnType<typeof createReleaseContent>;

function RegistrySession({ children }: Readonly<{ children: ReactNode }>) {
  const session = {
    status: content.expired ? 'expired' : 'ready',
    consumerRegistry: { packageName: () => null, releaseIdentity: (_id: string, version: string) => content.identity(version) },
  } as unknown as WorkshopConsumerRegistryContextValue;
  return <WorkshopConsumerRegistryContext.Provider value={session}>{children}</WorkshopConsumerRegistryContext.Provider>;
}

function showcase(releaseVersion = version) {
  return <ReleaseShowcase key={`${packageId}@${releaseVersion}`} packageId={packageId} packageCover={null} availability={content.availability} version={releaseVersion} />;
}

function renderShowcase(releaseVersion = version) {
  return render(showcase(releaseVersion), { wrapper: RegistrySession });
}

const SECTION_NAMES = {
  entries: t('entries'),
  image_assets: t('image_assets'),
  styles: entryKindLabel('style', 'en'),
  opening_presets: entryKindLabel('openingPreset', 'en'),
};

function section(key: keyof typeof SECTION_NAMES): Promise<HTMLElement> {
  return screen.findByRole('region', { name: SECTION_NAMES[key] });
}

async function entryTrigger(ordinal: number): Promise<HTMLElement> {
  return within(await section('entries')).getByRole('button', { name: new RegExp(`^Entry ${ordinal}(?!\\d)`, 'u') });
}

async function styleTrigger(ordinal: number): Promise<HTMLElement> {
  return within(await section('styles')).getByRole('button', { name: new RegExp(style(ordinal).path, 'u') });
}

/** The Wiki's embed of an entry, whose own preview may carry the same title. */
function embedOf(label: string): HTMLElement | null {
  return screen.queryAllByTitle(label).find((element) => element instanceof HTMLIFrameElement) ?? null;
}

async function waitForNoDialog(): Promise<void> {
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
}

beforeAll(async () => {
  // Compile the parts the page loads on demand before DOM wait timers start.
  await Promise.all([
    import('@daoyuan/release-presentation/ui/SafeReadme'),
    import('./ChangeModal'),
    import('@daoyuan/release-presentation/ui/client/entry-preview/OpeningPresetModal'),
    import('@daoyuan/release-presentation/ui/client/entry-preview/RegexEntry'),
    import('@daoyuan/release-presentation/ui/client/entry-preview/StyleFileModal'),
  ]);
});

beforeEach(() => {
  content = createReleaseContent();
  vi.stubGlobal('fetch', (path: string, options: RequestInit) => content.request(path, options));
  lifetimes.opened = 0;
  lifetimes.closed = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ReleaseShowcase loading', () => {
  it('shows a loading status until the release opens, then its README', async () => {
    renderShowcase();

    expect(screen.getByRole('status', { name: t('loading_release_content') })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: readmeHeading(version) })).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: t('loading_release_content') })).not.toBeInTheDocument();
  });

  it('hides the failure detail behind a retryable alert', async () => {
    content.openFailures.push(new Error('private transport detail'));
    renderShowcase();

    expect(await screen.findByRole('alert')).toHaveTextContent(t('release_content_temporarily_unavailable'));
    expect(document.body).not.toHaveTextContent('private transport detail');
  });

  it('hydrates the exact first page without reading the document or filling the remaining images', () => {
    render(<ReleaseShowcase packageId={packageId} packageCover={null} availability="available"
      version={version} initialContent={content.firstPage(version)} />, { wrapper: RegistrySession });
    expect(screen.getByRole('heading', { name: readmeHeading(version) })).toBeVisible();
    expect(content.request).not.toHaveBeenCalled();
  });

  it('discards a first page whose version differs from the pinned release', async () => {
    render(<ReleaseShowcase packageId={packageId} packageCover={null} availability="available"
      version="2.0.0" initialContent={content.firstPage(version)} />, { wrapper: RegistrySession });
    expect(screen.queryByRole('heading', { name: readmeHeading(version) })).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: readmeHeading('2.0.0') })).toBeVisible();
  });

  it('discards the same version under a different document identity and rejects a mismatched HTTP response', async () => {
    const stale = content.firstPage(version);
    stale.data.documentSha256 = 'f'.repeat(64);
    content.request.mockResolvedValueOnce(Response.json(stale));
    render(<ReleaseShowcase packageId={packageId} packageCover={null} availability="available"
      version={version} initialContent={stale} />, { wrapper: RegistrySession });
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.queryByRole('heading', { name: readmeHeading(version) })).not.toBeInTheDocument();
  });

  it('shows the release after a retry succeeds', async () => {
    content.openFailures.push(new Error('private transport detail'));
    renderShowcase();

    fireEvent.click(await screen.findByRole('button', { name: t('read_again') }));

    expect(await screen.findByRole('heading', { name: readmeHeading(version) })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the first page readable but offers no further reads after expiry', async () => {
    content.expired = true;
    const initial = content.firstPage(version);
    if (initial.data.view.kind !== 'overview') throw new Error('Expected an overview');
    const { readme } = initial.data.view.projection;
    readme.totalByteLength++;
    readme.truncated = true;
    render(<ReleaseShowcase packageId={packageId} packageCover={null} availability="available"
      version={version} initialContent={initial} />, { wrapper: RegistrySession });

    expect(await screen.findByText(t('the_directory_snapshot_expired_refresh_the_page_to_continue')))
      .toHaveRole('status');
    expect(screen.getByRole('heading', { name: readmeHeading(version) })).toBeVisible();
    expect(screen.getByRole('button', { name: t('continue_viewing') })).toBeDisabled();
    expect(within(await section('entries')).getByRole('button', { name: NEXT_PAGE })).toBeDisabled();
    expect(screen.queryByRole('button', { name: t('read_again') })).not.toBeInTheDocument();
  });

  it('keeps a yanked release document readable', async () => {
    content.availability = 'yanked';
    renderShowcase();

    expect(await screen.findByRole('heading', { name: readmeHeading(version) })).toBeInTheDocument();
    expect(await section('entries')).toBeInTheDocument();
  });

  it('cancels the open of the previous release when the route changes', async () => {
    content.holdOpens = true;
    const view = renderShowcase();
    await waitFor(() => expect(content.heldOpens).toHaveLength(1));

    view.rerender(showcase('2.0.0'));
    await waitFor(() => expect(content.heldOpens).toHaveLength(2));
    await act(async () => content.heldOpens[1]!.resolve());

    expect(content.heldOpens[0]!.signal?.aborted).toBe(true);
    expect(await screen.findByRole('heading', { name: readmeHeading('2.0.0') })).toBeInTheDocument();
  });

  it('cancels a pending open on unmount', async () => {
    content.holdOpens = true;
    const view = renderShowcase();
    await waitFor(() => expect(content.heldOpens).toHaveLength(1));

    view.unmount();

    expect(content.heldOpens[0]!.signal?.aborted).toBe(true);
  });
});

describe('ReleaseShowcase image assets', () => {
  it('completes the image inventory past the overview so the lightbox reaches the last image', async () => {
    // JSDOM has no layout; give the virtual gallery a visible viewport. The
    // virtualizer measures its scroll element's client box and each item's
    // offset box.
    for (const [property, size] of [['offsetWidth', 1024], ['offsetHeight', 160], ['clientWidth', 1024], ['clientHeight', 160]] as const) {
      vi.spyOn(HTMLElement.prototype, property, 'get').mockReturnValue(size);
    }
    renderShowcase();
    const assets = await section('image_assets');

    fireEvent.click(await within(assets).findByRole('button', { name: 'Asset 0' }));
    const lightbox = await screen.findByRole('dialog', { name: 'Asset 0' });
    for (let index = 0; index < 49; index += 1) fireEvent.keyDown(lightbox, { key: 'ArrowRight' });

    await waitFor(() => expect(within(lightbox).getByRole('button', { name: translate(uiMessages, 'en', 'nextImage') })).toBeEnabled());
    fireEvent.keyDown(lightbox, { key: 'ArrowRight' });
    expect(lightbox).toHaveAccessibleName('Asset 50');
    expect(within(lightbox).getByRole('img', { name: 'Asset 50' })).toBeInTheDocument();
    expect(within(lightbox).getByRole('button', { name: translate(uiMessages, 'en', 'nextImage') })).toBeDisabled();
    expect(within(assets).queryByRole('button', { name: NEXT_PAGE })).not.toBeInTheDocument();
  });
});

describe('ReleaseShowcase entries', () => {
  it('opens a regex entry as a structured preview rather than its raw source', async () => {
    renderShowcase();

    fireEvent.click(await entryTrigger(0));

    const dialog = await screen.findByRole('dialog', { name: regexScriptName });
    expect(within(dialog).getByRole('heading', { name: regexScriptName })).toBeInTheDocument();
    expect(within(dialog).getAllByRole('code')[0]).toHaveTextContent('/consumer/gi');
    expect(screen.queryByText(/"placement"/u)).not.toBeInTheDocument();
  });

  it('keeps Character and Worldbook additions in their shared release order', async () => {
    content = createReleaseContent(inventory({ entries: [entry(0, 'character'), entry(1, 'worldbook'), entry(2, 'character')] }));
    renderShowcase();
    const list = within(await section('entries')).getAllByRole('button', { name: /^Entry /u });
    expect(list.map((button) => button.textContent?.match(/^Entry \d+/u)?.[0])).toEqual(['Entry 0', 'Entry 1', 'Entry 2']);
  });

  it('pages entries to the rest of the inventory', async () => {
    renderShowcase();
    const entries = await section('entries');

    fireEvent.click(within(entries).getByRole('button', { name: NEXT_PAGE }));

    expect(await within(entries).findByRole('button', { name: /^Entry 80/u })).toBeInTheDocument();
    expect(within(entries).queryByRole('button', { name: /^Entry 0(?!\d)/u })).not.toBeInTheDocument();
    expect(entries).toHaveTextContent(t('showing_through_value_value', { value1: 81, value2: 81 }));
  });

  it('keeps focus on the trigger and lets Escape cancel a loading preview', async () => {
    content.hold('entry-detail');
    renderShowcase();
    const trigger = await entryTrigger(0);
    trigger.focus();

    fireEvent.click(trigger);

    await waitFor(() => expect(trigger).toHaveAttribute('aria-disabled', 'true'));
    expect(trigger).toBeEnabled();
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const loading = screen.getByRole('status', { name: t('loading_preview') });

    fireEvent.keyDown(trigger, { key: 'Escape' });

    expect(content.heldView('entry-detail')!.signal?.aborted).toBe(true);
    expect(loading).not.toBeInTheDocument();
    expect(trigger).not.toHaveAttribute('aria-disabled');
    expect(trigger).toHaveFocus();
  });

  it('returns focus to the entry after its preview closes', async () => {
    renderShowcase();
    const trigger = await entryTrigger(0);
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: regexScriptName });

    fireEvent.click(within(dialog).getByRole('button', { name: modalT('closeDetails') }));

    await waitForNoDialog();
    expect(trigger).toHaveFocus();
  });

  it('opens the next entry right after a preview closes', async () => {
    renderShowcase();
    fireEvent.click(await entryTrigger(0));
    const dialog = await screen.findByRole('dialog', { name: regexScriptName });
    fireEvent.click(within(dialog).getByRole('button', { name: modalT('closeDetails') }));
    await waitForNoDialog();

    fireEvent.click(await entryTrigger(1));

    expect(await screen.findByRole('dialog', { name: regexScriptName })).toBeInTheDocument();
  });

  it('closes each settled section read while the release stays open', async () => {
    renderShowcase();
    const entries = await section('entries');
    fireEvent.click(within(entries).getByRole('button', { name: NEXT_PAGE }));
    expect(await within(entries).findByRole('button', { name: /^Entry 80/u })).toBeInTheDocument();
    fireEvent.click(await entryTrigger(80));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    content.viewFailure = new Error('section read failed');
    fireEvent.click(await styleTrigger(0));
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    expect(lifetimes.opened).toBeGreaterThanOrEqual(3);
    await waitFor(() => expect(lifetimes.closed).toBe(lifetimes.opened));
  });

  it('keeps the overview readable when one section fails to load', async () => {
    content.viewFailure = new Error('private query transport detail');
    renderShowcase();

    fireEvent.click(await entryTrigger(0));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      t('this_section_is_temporarily_unavailable_other_content_can_still_be_vie'),
    );
    expect(screen.getByRole('heading', { name: readmeHeading(version) })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('private query transport detail');
  });
});

describe('ReleaseShowcase changes to existing entries', () => {
  const packageTarget = {
    packageId: `mod:pub_v1_${'c'.repeat(32)}.characters`,
    entryId: entryId(500),
  };

  beforeEach(() => {
    content = createReleaseContent(inventory({
      entries: [entry(0), replacement(1), replacement(2, 'character', packageTarget)],
    }));
  });

  it('lists them after the additions, each with its kind and target owner but no switch', async () => {
    renderShowcase();
    const entries = await section('entries');

    expect(within(entries).getAllByRole('heading', { level: 3 }).map(({ textContent }) => textContent)).toEqual([
      entryKindLabel('regex', 'en'),
      t('changes_to_existing_entries'),
    ]);
    const changes = within(entries).getByRole('region', { name: t('changes_to_existing_entries') });
    const [coreChange, packageChange] = within(changes).getAllByRole('button');
    expect(coreChange).toHaveTextContent(coreTarget.entryId);
    expect(coreChange).toHaveTextContent(t('replacement_target_kind_in_owner', {
      value1: entryKindLabel('regex', 'en'), value2: 'daoyuan.core',
    }));
    expect(packageChange).toHaveTextContent(packageTarget.entryId);
    expect(packageChange).toHaveTextContent(t('replacement_target_kind_in_owner', {
      value1: entryKindLabel('character', 'en'), value2: 'characters',
    }));
    expect(changes).not.toHaveTextContent(t('enabled_by_default'));
    expect(changes).not.toHaveTextContent(t('disabled_by_default'));
  });

  it('opens a change by its target and changed fields', async () => {
    content = createReleaseContent(inventory({ entries: [replacement(1, 'character', packageTarget)] }));
    renderShowcase();
    const changes = within(await section('entries')).getByRole('region', { name: t('changes_to_existing_entries') });

    fireEvent.click(within(changes).getByRole('button'));

    const dialog = await screen.findByRole('dialog', { name: t('changes_an_existing_entry') });
    expect(within(dialog).getByText(packageTarget.packageId)).toBeInTheDocument();
    expect(within(dialog).getByText('/findRegex')).toBeInTheDocument();
  });
});

describe('ReleaseShowcase styles', () => {
  it('opens a style file under its own name', async () => {
    renderShowcase();
    fireEvent.click(await styleTrigger(0));

    const dialog = await screen.findByRole('dialog', { name: 'style-000.css' });
    expect(within(dialog).getByText(style(0).path)).toBeInTheDocument();
    expect(within(dialog).getByRole('code')).toHaveTextContent(styleSource);
  });

  it('closes the open style when the style page changes', async () => {
    renderShowcase();
    const styles = await section('styles');
    fireEvent.click(await styleTrigger(0));
    await within(await screen.findByRole('dialog', { name: 'style-000.css' })).findByRole('code');

    fireEvent.click(within(styles).getByRole('button', { name: NEXT_PAGE }));

    expect(await within(styles).findByText(style(80).path)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('cancels a pending style preview on unmount', async () => {
    content.hold('style-detail');
    const view = renderShowcase();
    fireEvent.click(await styleTrigger(0));
    await waitFor(() => expect(content.heldView('style-detail')).toBeDefined());

    view.unmount();

    expect(content.heldView('style-detail')!.signal?.aborted).toBe(true);
  });
});

describe('ReleaseShowcase stale previews', () => {
  it.each([
    {
      inventoryKey: 'entries',
      detailKind: 'entry-detail',
      trigger: () => entryTrigger(0),
      nextPageItem: /^Entry 80/u,
      staleText: new RegExp(regexScriptName, 'u'),
    },
    {
      inventoryKey: 'styles',
      detailKind: 'style-detail',
      trigger: () => styleTrigger(0),
      nextPageItem: new RegExp(style(80).path, 'u'),
      staleText: /color: red/u,
    },
  ] as const)('drops a pending $inventoryKey preview when its inventory page changes', async (fixture) => {
    content.hold(fixture.detailKind);
    renderShowcase();
    const list = await section(fixture.inventoryKey);
    fireEvent.click(await fixture.trigger());
    await waitFor(() => expect(content.heldView(fixture.detailKind)).toBeDefined());

    fireEvent.click(within(list).getByRole('button', { name: NEXT_PAGE }));
    await within(list).findByRole('button', { name: fixture.nextPageItem });
    await act(async () => content.heldView(fixture.detailKind)!.resolve());

    expect(content.heldView(fixture.detailKind)!.signal?.aborted).toBe(true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(fixture.staleText)).not.toBeInTheDocument();
  });

  async function openStyleWhileEntryLoads() {
    content.hold('entry-detail');
    content.hold('style-detail');
    renderShowcase();
    const entry = await entryTrigger(0);
    const styleButton = await styleTrigger(0);
    entry.focus();
    fireEvent.click(entry);
    await waitFor(() => expect(content.heldView('entry-detail')).toBeDefined());
    styleButton.focus();
    fireEvent.click(styleButton);
    await act(async () => {
      content.heldView('entry-detail')!.resolve();
      content.heldView('style-detail')!.resolve();
    });
    return styleButton;
  }

  it('shows only the style preview when a style opens while an entry preview loads', async () => {
    await openStyleWhileEntryLoads();

    expect(await screen.findByRole('dialog', { name: 'style-000.css' })).toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.queryByRole('dialog', { name: regexScriptName })).not.toBeInTheDocument();
    expect(content.heldView('entry-detail')!.signal?.aborted).toBe(true);
  });

  it('returns focus to the style that replaced a pending entry preview', async () => {
    const styleButton = await openStyleWhileEntryLoads();
    const dialog = await screen.findByRole('dialog', { name: 'style-000.css' });

    fireEvent.click(within(dialog).getByRole('button', { name: modalT('closeDetails') }));

    await waitForNoDialog();
    expect(styleButton).toHaveFocus();
  });
});

describe('ReleaseShowcase opening presets', () => {
  const presetId = entryId(900);
  const preset: OpeningPreset = {
    displayName: '失忆的小琳狐',
    scope: 'complete',
    values: {
      mode: 'simple',
      protagonist: {
        name: '小琳狐',
        identity: '失去记忆的狐族旅人',
        spiritRoot: '木灵根',
        techniques: [{ name: '归元诀', description: '凝气归元', proficiency: 0 }],
        fortunes: [{ name: '旧梦', description: '梦中有人呼唤' }],
      },
      companions: [{ name: '勇敢妞妞', personality: '勇敢而执着' }],
      opening: { kind: 'generated', scene: '在青丘山脚醒来。' },
    },
  };

  beforeEach(() => {
    content = createReleaseContent(inventory({ presets: new Map([[presetId, preset]]) }));
  });

  async function presetTrigger(): Promise<HTMLElement> {
    return within(await section('opening_presets')).getByRole('button', { name: new RegExp(preset.displayName, 'u') });
  }

  it('lists opening presets after the runtime entries and styles', async () => {
    renderShowcase();

    const presets = await section('opening_presets');

    const follows = (earlier: HTMLElement) => earlier.compareDocumentPosition(presets) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(follows(await section('entries'))).toBeTruthy();
    expect(follows(await section('styles'))).toBeTruthy();
  });

  it('shows the preset values in its preview', async () => {
    renderShowcase();

    fireEvent.click(await presetTrigger());

    const dialog = await screen.findByRole('dialog', { name: preset.displayName });
    for (const value of ['木灵根', '归元诀', '梦中有人呼唤', '勇敢而执着', '在青丘山脚醒来']) {
      expect(dialog).toHaveTextContent(value);
    }
  });

  it('returns focus to the preset after its preview closes', async () => {
    renderShowcase();
    const trigger = await presetTrigger();
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: preset.displayName });

    fireEvent.click(within(dialog).getByRole('button', { name: modalT('closeDetails') }));

    await waitForNoDialog();
    expect(trigger).toHaveFocus();
  });
});

describe('ReleaseShowcase Wiki embeds', () => {
  /** The app's Wiki documents this release's character and worldbook entries at a path naming the release. */
  const embedPath = (releasePackageId: string, releaseVersion: string, id: string) => (
    `/embed/${releasePackageId}/${releaseVersion}/${id.slice('entry_'.length)}`
  );

  function renderWithEmbeds(documented: (id: string) => boolean | undefined = () => true) {
    const actions: ConsumerRegistryActions = {
      slots: {
        DirectoryPackageAction: () => null,
        DirectoryPackageStatus: () => null,
        ExactReleaseAction: () => null,
        RegistryStatus: () => null,
        UnavailablePackageAction: () => null,
        useEntryWikiEmbed: (releasePackageId, releaseVersion) => (id) => {
          const match = documented(id);
          return match === undefined ? undefined : match ? embedPath(releasePackageId, releaseVersion, id) : null;
        },
      },
      installedPackageIds: new Set<string>(),
      isPackageUpdatable: () => false,
    };
    const page = () => (
      <ConsumerRegistryActionsContext.Provider value={actions}>
        <ReleaseShowcase packageId={packageId} packageCover={null} availability={content.availability} version={version} />
      </ConsumerRegistryActionsContext.Provider>
    );
    const view = render(page(), { wrapper: RegistrySession });
    return () => view.rerender(page());
  }

  function postFromFrame(frame: HTMLIFrameElement, message: DaoyuanEmbedMessage): void {
    act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        data: encodeDaoyuanEmbedMessage(message),
        origin: window.location.origin,
        source: frame.contentWindow,
      }));
    });
  }

  beforeEach(() => {
    const entries = (['character', 'worldbook', 'regex'] as const).map((kind, ordinal) => ({ ...entry(ordinal, kind), ordinal: kind === 'regex' ? 0 : ordinal }));
    content = createReleaseContent(inventory({ entries }));
  });

  it.each([[0, 'character'], [1, 'worldbook']] as const)(
    'opens the Wiki document of entry %i, a %s, instead of the raw preview',
    async (ordinal, _kind) => {
      renderWithEmbeds();

      fireEvent.click(await entryTrigger(ordinal));

      const frame = screen.getByTitle<HTMLIFrameElement>(`Entry ${ordinal}`);
      const loading = screen.getByRole('status', { name: t('loading_preview') });
      expect(new URL(frame.src).pathname).toBe(embedPath(packageId, version, entryId(ordinal)));
      postFromFrame(frame, createEmbedReadyMessage());
      expect(loading).not.toBeInTheDocument();
      expect(frame).toHaveFocus();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    },
  );

  it('keeps Registry\'s preview for a change to an existing character', async () => {
    const target = { packageId: `mod:pub_v1_${'c'.repeat(32)}.characters`, entryId: entryId(500) };
    content = createReleaseContent(inventory({ entries: [entry(0, 'character'), replacement(1, 'character', target)] }));
    renderWithEmbeds();
    const changes = within(await section('entries')).getByRole('region', { name: t('changes_to_existing_entries') });

    fireEvent.click(within(changes).getByRole('button'));

    expect(await screen.findByRole('dialog', { name: t('changes_an_existing_entry') })).toBeInTheDocument();
    expect(embedOf(target.entryId)).toBeNull();
  });

  it('keeps the raw preview for a kind the Wiki does not document', async () => {
    renderWithEmbeds();

    fireEvent.click(await entryTrigger(2));

    expect(await screen.findByRole('dialog', { name: regexScriptName })).toBeInTheDocument();
    expect(embedOf('Entry 2')).not.toBeInTheDocument();
  });

  it('waits for a pending publication and keeps the chosen frame through revalidation', async () => {
    let published: boolean | undefined;
    const update = renderWithEmbeds(() => published);
    fireEvent.click(await entryTrigger(0));
    expect(embedOf('Entry 0')).toBeNull();
    expect(screen.getByRole('status', { name: t('loading_preview') })).toBeVisible();

    published = true;
    update();
    const frame = await screen.findByTitle<HTMLIFrameElement>('Entry 0');
    expect(new URL(frame.src).pathname).toBe(embedPath(packageId, version, entryId(0)));
    published = false;
    update();
    expect(screen.getByTitle('Entry 0')).toBe(frame);
  });

  it('opens the exact Workshop embed for an entry without a matching Wiki document', async () => {
    renderWithEmbeds(() => false);

    fireEvent.click(await entryTrigger(0));

    const frame = screen.getByTitle<HTMLIFrameElement>('Entry 0');
    expect(new URL(frame.src).pathname).toBe(workshopModalEntryEmbedPath(packageId, version, entryId(0)));
  });

  it('closes the embed when it asks to, without a raw preview', async () => {
    renderWithEmbeds();
    fireEvent.click(await entryTrigger(0));

    postFromFrame(screen.getByTitle('Entry 0'), createEmbedCloseMessage());

    expect(embedOf('Entry 0')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('loads the Tavern dialog again for another entry after its download failed', async () => {
    vi.stubGlobal('parent', {});
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    inlineDialog.failures = 1;
    renderWithEmbeds();
    fireEvent.click(await entryTrigger(0));
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    fireEvent.click(await entryTrigger(1));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByText(t('this_section_is_temporarily_unavailable_other_content_can_still_be_vie'), { exact: false })).not.toBeInTheDocument();
  });

  it('keeps an open embed when the Index expires', async () => {
    const update = renderWithEmbeds();
    fireEvent.click(await entryTrigger(0));
    const frame = screen.getByTitle('Entry 0');

    content.expired = true;
    update();

    expect(await screen.findByText(t('the_directory_snapshot_expired_refresh_the_page_to_continue'))).toBeInTheDocument();
    expect(screen.getByTitle('Entry 0')).toBe(frame);
  });

  it('hands a failed Wiki frame to Workshop once, ignoring messages from the old frame', async () => {
    renderWithEmbeds();
    fireEvent.click(await entryTrigger(0));
    const wiki = screen.getByTitle<HTMLIFrameElement>('Entry 0');
    const source = wiki.contentWindow;
    postFromFrame(wiki, createEmbedErrorMessage('Wiki embed failed', '/embed/error'));

    const fallback = screen.getByTitle<HTMLIFrameElement>('Entry 0');
    expect(new URL(fallback.src).pathname).toBe(workshopModalEntryEmbedPath(packageId, version, entryId(0)));
    fireEvent(window, new MessageEvent('message', {
      source, origin: window.location.origin, data: encodeDaoyuanEmbedMessage(createEmbedCloseMessage()),
    }));
    expect(fallback).toBeInTheDocument();
    postFromFrame(fallback, createEmbedErrorMessage('Unavailable', '/embed/error'));
    expect(embedOf('Entry 0')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t('try_again') }));
    expect(new URL(screen.getByTitle<HTMLIFrameElement>('Entry 0').src).pathname)
      .toBe(workshopModalEntryEmbedPath(packageId, version, entryId(0)));
    expect(content.request).toHaveBeenCalledTimes(1);
  });
});
