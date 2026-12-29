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
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createEmbedCloseMessage,
  createEmbedErrorMessage,
  createEmbedReadyMessage,
  encodeDaoyuanEmbedMessage,
  type DaoyuanEmbedMessage,
} from '@daoyuan/embed/protocol/messages';
import { modalMessages } from '@daoyuan/modal/messages';
import { RegistryClientProfileLimitExceededError } from '@daoyuan/domain/registry/snapshot';
import type { ConsumerRegistryActions } from '@daoyuan/registry/action-slots';
import {
  WorkshopConsumerReleaseContentError as ReleaseContentError,
  type WorkshopConsumerReleaseContentClient,
} from '@daoyuan/registry/client';
import { formatBytes } from '@daoyuan/release-presentation/domain/format-bytes';
import { uiMessages } from '@daoyuan/ui/messages';
import { entryKindLabelForLocale, regexPlacementLabelsForLocale } from '@daoyuan/registry/domain/presentation';
import type {
  ConsumerReleaseContentV1,
  ConsumerReleaseEntryDetailPageV1,
} from '@daoyuan/registry/domain/release-document-presentation';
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

const t = (key: keyof typeof registryMessages.en, parameters?: MessageParameters) => (
  translate(registryMessages, 'en', key, parameters)
);
const modalT = (key: keyof typeof modalMessages.en) => translate(modalMessages, 'en', key);
// Presentation labels come through the domain's public lookups; their catalog is not a package entry.
const userInputPlacement = regexPlacementLabelsForLocale('en')[1]!;
const NEXT_PAGE = translate(workshopShellMessages, 'en', 'pagerlabels.nextPage');
const NEXT_SECTION = translate(workshopShellMessages, 'en', 'pagerlabels.nextSection');
const PREVIOUS_SECTION = translate(workshopShellMessages, 'en', 'pagerlabels.previousSection');

const packageId = 'dlc:daoyuan.consumer_content';
const version = '1.0.0';

type ContentView = Parameters<WorkshopConsumerReleaseContentClient['query']>[2];
type ContentResult = Awaited<ReturnType<WorkshopConsumerReleaseContentClient['query']>>;
type InventoryEntry = ConsumerReleaseContentV1['entries']['items'][number];
type EntryKind = InventoryEntry['kind'];
type OpeningPreset = Extract<ConsumerReleaseEntryDetailPageV1, { presentation: 'opening-preset' }>['preset'];

const entryId = (ordinal: number) => (
  `entry_018f0000-0000-7000-8000-${String(ordinal).padStart(12, '0')}`
);

function entry(ordinal: number, kind: EntryKind = 'regex'): InventoryEntry {
  return { entryId: entryId(ordinal), kind, operation: 'add', ordinal, defaultEnabled: true, label: `Entry ${ordinal}` };
}

const coreTarget = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.workshop_character_injection' };
const replacementPatch = [{ op: 'replace', path: '/findRegex', value: '/patched/gi' }];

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
const regexEntrySource = JSON.stringify({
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
});
const oversizedTail = 'oversized entry tail';
const styleSources = [
  '.consumer { color: red; } /* normalized CSS page one */',
  '.consumer { color: blue; } /* normalized CSS page two */',
] as const;
const styleSecondOffset = 40_000;

/** The release behind the fake: 81 entries, 51 images and 81 styles, one page past each overview. */
type Inventory = Readonly<{
  entries: readonly InventoryEntry[];
  assets: readonly ReturnType<typeof asset>[];
  styles: readonly ReturnType<typeof style>[];
  oversizedEntryIds: ReadonlySet<string>;
  presets: ReadonlyMap<string, OpeningPreset>;
}>;

const PAGE_ITEMS = { entries: 80, assets: 50, styles: 80 } as const;

function inventory(overrides: Partial<Inventory> = {}): Inventory {
  return {
    entries: Array.from({ length: 81 }, (_, ordinal) => entry(ordinal)),
    assets: Array.from({ length: 51 }, (_, ordinal) => asset(ordinal)),
    styles: Array.from({ length: 81 }, (_, ordinal) => style(ordinal)),
    oversizedEntryIds: new Set(),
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
  availability: ConsumerReleaseContentV1['availability'],
): ConsumerReleaseContentV1 {
  const head = <Item,>(items: readonly Item[], size: number) => ({
    items: items.slice(0, size),
    totalCount: items.length,
    truncated: items.length > size,
  });
  return {
    packageId,
    version: releaseVersion,
    availability,
    readme: {
      preview: `# ${readmeHeading(releaseVersion)}`,
      totalByteLength: 17,
      truncated: false,
      allowedImageUrls: [],
    },
    entries: head(release.entries, PAGE_ITEMS.entries),
    assets: head(release.assets, PAGE_ITEMS.assets),
    styles: head(release.styles, PAGE_ITEMS.styles),
    relations: { dependencies: [], conflicts: [], ineligibleComponentIds: [], totalCount: 0, truncated: false },
    ...(release.presets.size > 0
      ? {
        openingPresets: [...release.presets].map(([presetId, preset]) => ({
          entryId: presetId,
          displayName: preset.displayName,
          scope: preset.scope,
        })),
      }
      : {}),
  };
}

function entryDetailOf(release: Inventory, view: Extract<ContentView, { kind: 'entry-detail' }>): ConsumerReleaseEntryDetailPageV1 {
  const preset = release.presets.get(view.entryId);
  if (preset) return { packageId, version, entryId: view.entryId, presentation: 'opening-preset', preset };
  const item = release.entries.find((candidate) => candidate.entryId === view.entryId)!;
  if (item.operation === 'replace') {
    const patchSource = JSON.stringify({ target: item.target, patch: replacementPatch }, null, 2);
    return {
      presentation: 'source',
      operation: 'replace',
      packageId,
      version,
      entryId: view.entryId,
      kind: item.kind,
      target: item.target,
      page: {
        offset: 0,
        source: patchSource,
        totalLength: patchSource.length,
        totalByteLength: new TextEncoder().encode(patchSource).byteLength,
        nextOffset: null,
      },
    };
  }
  const oversized = release.oversizedEntryIds.has(view.entryId);
  const source = view.offset === 0 ? (item.kind === 'regex' ? regexEntrySource : '{}') : oversizedTail;
  return {
    presentation: 'source',
    operation: 'add',
    packageId,
    version,
    entryId: view.entryId,
    kind: item.kind,
    page: {
      offset: view.offset,
      source,
      totalLength: regexEntrySource.length + oversizedTail.length,
      totalByteLength: 2_048,
      nextOffset: oversized && view.offset === 0 ? 1_024 : null,
    },
  };
}

function answer(release: Inventory, view: ContentView): ContentResult {
  switch (view.kind) {
    case 'entries':
      return { kind: 'entries', projection: { packageId, version, ...page(release.entries, view.offset, PAGE_ITEMS.entries) } };
    case 'assets':
      return { kind: 'assets', projection: { packageId, version, ...page(release.assets, view.offset, PAGE_ITEMS.assets) } };
    case 'styles':
      return { kind: 'styles', projection: { packageId, version, ...page(release.styles, view.offset, PAGE_ITEMS.styles) } };
    case 'entry-detail':
      return { kind: 'entry-detail', projection: entryDetailOf(release, view) };
    case 'style-detail': {
      const source = styleSources[view.offset === 0 ? 0 : 1];
      return {
        kind: 'style-detail',
        projection: {
          packageId,
          version,
          path: view.path,
          page: {
            offset: view.offset,
            source,
            totalLength: styleSecondOffset + source.length,
            totalByteLength: 65_600,
            nextOffset: view.offset === 0 ? styleSecondOffset : null,
          },
        },
      };
    }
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
    availability: 'available' as ConsumerReleaseContentV1['availability'],
    holdOpens: false,
    openFailures: [] as Error[],
    viewFailure: null as Error | null,
  };
  const client: WorkshopConsumerReleaseContentClient = {
    matchesEntries: () => Promise.resolve(false),
    open(_packageId, releaseVersion, options) {
      const failure = state.openFailures.shift();
      if (failure) return Promise.reject(failure);
      const overview = overviewOf(release, releaseVersion, state.availability);
      if (!state.holdOpens) return Promise.resolve(overview);
      return new Promise((resolve) => {
        heldOpens.push({ version: releaseVersion, signal: options?.signal, resolve: (value) => resolve(value ?? overview) });
      });
    },
    query(_packageId, _version, view, options) {
      if (state.viewFailure) return Promise.reject(state.viewFailure);
      if (!heldKinds.has(view.kind)) return Promise.resolve(answer(release, view));
      return new Promise((resolve) => {
        heldViews.push({ view, signal: options?.signal, resolve: (value) => resolve(value ?? answer(release, view)) });
      });
    },
  };
  return Object.assign(state, {
    client,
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
  const session = { releaseContent: content.client } as unknown as WorkshopConsumerRegistryContextValue;
  return <WorkshopConsumerRegistryContext.Provider value={session}>{children}</WorkshopConsumerRegistryContext.Provider>;
}

function showcase(releaseVersion = version) {
  return <ReleaseShowcase key={`${packageId}@${releaseVersion}`} packageId={packageId} version={releaseVersion} />;
}

function renderShowcase(releaseVersion = version) {
  return render(showcase(releaseVersion), { wrapper: RegistrySession });
}

function section(key: 'entries' | 'styles' | 'image_assets' | 'opening_presets'): Promise<HTMLElement> {
  return screen.findByRole('region', { name: t(key) });
}

async function entryTrigger(ordinal: number): Promise<HTMLElement> {
  return within(await section('entries')).getByRole('button', { name: new RegExp(`^Entry ${ordinal}(?!\\d)`, 'u') });
}

async function styleTrigger(ordinal: number): Promise<HTMLElement> {
  return within(await section('styles')).getByRole('button', { name: new RegExp(style(ordinal).path, 'u') });
}

async function waitForNoDialog(): Promise<void> {
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
}

beforeAll(async () => {
  // Compile the parts the page loads on demand before DOM wait timers start.
  await Promise.all([
    import('@daoyuan/release-presentation/ui/SafeReadme'),
    import('./EntryModal'),
    import('./StyleModal'),
  ]);
});

beforeEach(() => {
  content = createReleaseContent();
  lifetimes.opened = 0;
  lifetimes.closed = 0;
});

afterEach(() => {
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

  it('shows which client budget refused the release in its copyable details', async () => {
    content.openFailures.push(new ReleaseContentError('CLIENT_PROFILE_LIMIT_EXCEEDED', {
      cause: new RegistryClientProfileLimitExceededError('releaseDocumentBytes', 20, 10),
    }));
    renderShowcase();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('CLIENT_PROFILE_LIMIT_EXCEEDED');
    expect(alert).toHaveTextContent('releaseDocumentBytes');
  });

  it('shows the release after a retry succeeds', async () => {
    content.openFailures.push(new Error('private transport detail'));
    renderShowcase();

    fireEvent.click(await screen.findByRole('button', { name: t('read_again') }));

    expect(await screen.findByRole('heading', { name: readmeHeading(version) })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks for a page refresh instead of a retry when the pinned snapshot expires', async () => {
    content.openFailures.push(new ReleaseContentError('SNAPSHOT_EXPIRED'));
    renderShowcase();

    expect(await screen.findByText(t('the_directory_snapshot_expired_refresh_the_page_to_continue')))
      .toHaveRole('status');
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
    for (let index = 0; index < 50; index += 1) fireEvent.keyDown(lightbox, { key: 'ArrowRight' });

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
    expect(within(dialog).getByText('/consumer/gi')).toBeInTheDocument();
    expect(within(dialog).getByText(new RegExp(userInputPlacement, 'u'))).toBeInTheDocument();
    expect(screen.queryByText(/"placement"/u)).not.toBeInTheDocument();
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

  it('shows an oversized entry as paged source under its list label', async () => {
    content = createReleaseContent(inventory({ oversizedEntryIds: new Set([entryId(0)]) }));
    renderShowcase();

    fireEvent.click(await entryTrigger(0));

    const dialog = await screen.findByRole('dialog', { name: 'Entry 0' });
    expect(await within(dialog).findByText(/"scriptName"/u)).toBeInTheDocument();
    expect(dialog).toHaveTextContent(t('entry_source_value', { value1: formatBytes(2_048, 'en') }));
    expect(within(dialog).queryByRole('heading', { name: regexScriptName })).not.toBeInTheDocument();
  });

  it('reads the next section of an oversized entry', async () => {
    content = createReleaseContent(inventory({ oversizedEntryIds: new Set([entryId(0)]) }));
    renderShowcase();
    fireEvent.click(await entryTrigger(0));
    const dialog = await screen.findByRole('dialog', { name: 'Entry 0' });

    fireEvent.click(within(dialog).getByRole('button', { name: NEXT_SECTION }));

    expect(await within(dialog).findByText(oversizedTail)).toBeInTheDocument();
    expect(within(dialog).queryByText(/"scriptName"/u)).not.toBeInTheDocument();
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
      entryKindLabelForLocale('regex', 'en'),
      t('changes_to_existing_entries'),
    ]);
    const changes = within(entries).getByRole('region', { name: t('changes_to_existing_entries') });
    const [coreChange, packageChange] = within(changes).getAllByRole('button');
    expect(coreChange).toHaveTextContent(coreTarget.entryId);
    expect(coreChange).toHaveTextContent(t('replacement_target_kind_in_owner', {
      value1: entryKindLabelForLocale('regex', 'en'), value2: 'daoyuan.core',
    }));
    expect(packageChange).toHaveTextContent(packageTarget.entryId);
    expect(packageChange).toHaveTextContent(t('replacement_target_kind_in_owner', {
      value1: entryKindLabelForLocale('character', 'en'), value2: 'characters',
    }));
    expect(changes).not.toHaveTextContent(t('enabled_by_default'));
    expect(changes).not.toHaveTextContent(t('disabled_by_default'));
  });

  it('opens the ordered patch of a change in the source preview', async () => {
    renderShowcase();
    const changes = within(await section('entries')).getByRole('region', { name: t('changes_to_existing_entries') });

    fireEvent.click(within(changes).getAllByRole('button')[0]!);

    const dialog = await screen.findByRole('dialog', { name: coreTarget.entryId });
    expect(within(dialog).getByText(t('changes_an_existing_entry'))).toBeInTheDocument();
    expect(within(dialog).getByText(/"path": "\/findRegex"/u)).toBeInTheDocument();
    expect(within(dialog).queryByRole('heading', { name: regexScriptName })).not.toBeInTheDocument();
  });
});

describe('ReleaseShowcase styles', () => {
  it('pages forward and back through a style source', async () => {
    renderShowcase();
    fireEvent.click(await styleTrigger(0));
    const dialog = await screen.findByRole('dialog', { name: style(0).path });
    await within(dialog).findByText(/color: red/u);

    fireEvent.click(within(dialog).getByRole('button', { name: NEXT_SECTION }));
    expect(await within(dialog).findByText(/color: blue/u)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: PREVIOUS_SECTION }));
    expect(await within(dialog).findByText(/color: red/u)).toBeInTheDocument();
  });

  it('closes the open style when the style page changes', async () => {
    renderShowcase();
    const styles = await section('styles');
    fireEvent.click(await styleTrigger(0));
    await within(await screen.findByRole('dialog', { name: style(0).path })).findByText(/color: red/u);

    fireEvent.click(within(styles).getByRole('button', { name: NEXT_PAGE }));

    expect(await within(styles).findByText(style(80).path)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(/color: red/u)).not.toBeInTheDocument();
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

    expect(await screen.findByRole('dialog', { name: style(0).path })).toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.queryByRole('dialog', { name: regexScriptName })).not.toBeInTheDocument();
    expect(content.heldView('entry-detail')!.signal?.aborted).toBe(true);
  });

  it('returns focus to the style that replaced a pending entry preview', async () => {
    const styleButton = await openStyleWhileEntryLoads();
    const dialog = await screen.findByRole('dialog', { name: style(0).path });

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

  function renderWithEmbeds(documented: (id: string) => boolean = () => true) {
    const actions: ConsumerRegistryActions = {
      slots: {
        DirectoryPackageAction: () => null,
        DirectoryPackageStatus: () => null,
        ExactReleaseAction: () => null,
        RegistryStatus: () => null,
        UnavailablePackageAction: () => null,
        useEntryWikiEmbed: (releasePackageId, releaseVersion) => (id) => (
          documented(id) ? embedPath(releasePackageId, releaseVersion, id) : null
        ),
      },
      installedPackageIds: new Set<string>(),
      isPackageUpdatable: () => false,
    };
    render(
      <ConsumerRegistryActionsContext.Provider value={actions}>
        <ReleaseShowcase packageId={packageId} version={version} />
      </ConsumerRegistryActionsContext.Provider>,
      { wrapper: RegistrySession },
    );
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
    const entries = (['character', 'worldbook', 'regex'] as const).map((kind, ordinal) => entry(ordinal, kind));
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

    expect(await screen.findByRole('dialog', { name: target.entryId })).toBeInTheDocument();
    expect(screen.queryByTitle(target.entryId)).not.toBeInTheDocument();
  });

  it('keeps the raw preview for a kind the Wiki does not document', async () => {
    renderWithEmbeds();

    fireEvent.click(await entryTrigger(2));

    expect(await screen.findByRole('dialog', { name: regexScriptName })).toBeInTheDocument();
    expect(screen.queryByTitle('Entry 2')).not.toBeInTheDocument();
  });

  it('keeps the raw preview for an entry without a document for this release', async () => {
    renderWithEmbeds(() => false);

    fireEvent.click(await entryTrigger(0));

    expect(await screen.findByRole('dialog', { name: 'Entry 0' })).toBeInTheDocument();
    expect(screen.queryByTitle('Entry 0')).not.toBeInTheDocument();
  });

  it('closes the embed when it asks to, without a raw preview', async () => {
    renderWithEmbeds();
    fireEvent.click(await entryTrigger(0));

    postFromFrame(screen.getByTitle('Entry 0'), createEmbedCloseMessage());

    expect(screen.queryByTitle('Entry 0')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps loading through a failed embed until the local preview is ready', async () => {
    content.hold('entry-detail');
    renderWithEmbeds();
    fireEvent.click(await entryTrigger(0));

    postFromFrame(screen.getByTitle('Entry 0'), createEmbedErrorMessage('Wiki embed failed', '/embed/error'));

    const loading = screen.getByRole('status', { name: t('loading_preview') });
    expect(screen.queryByTitle('Entry 0')).not.toBeInTheDocument();
    await act(async () => content.heldView('entry-detail')!.resolve());

    expect(await screen.findByRole('dialog', { name: 'Entry 0' })).toBeInTheDocument();
    expect(loading).not.toBeInTheDocument();
  });

  it('keeps the raw preview for an entry whose embed failed when it is opened again', async () => {
    renderWithEmbeds();
    fireEvent.click(await entryTrigger(0));
    postFromFrame(screen.getByTitle('Entry 0'), createEmbedErrorMessage('Wiki embed failed', '/embed/error'));
    const dialog = await screen.findByRole('dialog', { name: 'Entry 0' });
    fireEvent.click(within(dialog).getByRole('button', { name: modalT('closeDetails') }));
    await waitForNoDialog();

    fireEvent.click(await entryTrigger(0));

    expect(await screen.findByRole('dialog', { name: 'Entry 0' })).toBeInTheDocument();
    expect(screen.queryByTitle('Entry 0')).not.toBeInTheDocument();
  });
});
