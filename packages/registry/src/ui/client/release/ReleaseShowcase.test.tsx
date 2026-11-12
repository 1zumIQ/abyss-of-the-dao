/** @vitest-environment jsdom */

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
  encodeDaoyuanEmbedMessage,
  type DaoyuanEmbedMessage,
} from '@daoyuan/modal/embed/protocol/messages';
import type { ConsumerEntryEmbedResolver, ConsumerRegistryActions } from '@daoyuan/registry/action-slots';
import {
  WorkshopConsumerReleaseContentError as ReleaseContentError,
} from '@daoyuan/registry/client';
import type {
  ConsumerReleaseAssetPageV1,
  ConsumerReleaseContentV1,
  ConsumerReleaseEntryDetailPageV1,
  ConsumerReleaseEntryPageV1,
  ConsumerReleaseStyleDetailPageV1,
  ConsumerReleaseStylePageV1,
} from '@daoyuan/registry/domain/release-document-presentation';

import { ConsumerRegistryActionsContext } from '../ConsumerRegistryActionsContext';
import { ReleaseShowcase } from './ReleaseShowcase';

const releaseContent = vi.hoisted(() => ({
  open: vi.fn(),
  query: vi.fn(),
}));

vi.mock(
  '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext',
  () => ({
    useWorkshopConsumerRegistry: () => ({ releaseContent }),
  }),
);

vi.mock('@daoyuan/ui/badge', () => ({
  Badge: ({ children }: Readonly<{ children: ReactNode }>) => <span>{children}</span>,
}));

const packageId = 'dlc:daoyuan.consumer_content';
const version = '1.0.0';
const styleNextOffset = 40_000;
type ConsumerReleaseEntrySourceDetail = Extract<
  ConsumerReleaseEntryDetailPageV1,
  Readonly<{ presentation: 'source' }>
>;

const entryId = (ordinal: number) => (
  `entry_018f0000-0000-7000-8000-${String(ordinal).padStart(12, '0')}`
);
const assetId = (ordinal: number) => (
  `asset_018f0000-0000-7000-8000-${String(ordinal).padStart(12, '0')}`
);

function entry(ordinal: number) {
  return {
    entryId: entryId(ordinal),
    kind: 'regex' as const,
    ordinal,
    defaultEnabled: true,
    label: `Entry ${ordinal}`,
  };
}

function asset(ordinal: number) {
  const sha256 = ordinal.toString(16).padStart(64, '0');
  return {
    assetId: assetId(ordinal),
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
  return {
    path: `assets/style-${String(ordinal).padStart(3, '0')}.css`,
    ordinal,
    byteLength: 65_536 + ordinal,
  };
}

function overview(
  availability: ConsumerReleaseContentV1['availability'] = 'available',
): ConsumerReleaseContentV1 {
  return {
    packageId,
    version,
    availability,
    readme: {
      preview: '# Verified README',
      totalByteLength: 17,
      truncated: false,
      allowedImageUrls: [],
    },
    entries: {
      items: Array.from({ length: 80 }, (_, ordinal) => entry(ordinal)),
      totalCount: 81,
      truncated: true,
    },
    assets: {
      items: Array.from({ length: 50 }, (_, ordinal) => asset(ordinal)),
      totalCount: 51,
      truncated: true,
    },
    styles: {
      items: Array.from({ length: 80 }, (_, ordinal) => style(ordinal)),
      totalCount: 81,
      truncated: true,
    },
    relations: {
      dependencies: [],
      conflicts: [],
      totalCount: 0,
      truncated: false,
    },
  };
}

function entryPage(): ConsumerReleaseEntryPageV1 {
  return {
    packageId,
    version,
    offset: 80,
    items: [entry(80)],
    totalCount: 81,
    nextOffset: null,
  };
}

function assetPage(): ConsumerReleaseAssetPageV1 {
  return {
    packageId,
    version,
    offset: 50,
    items: [asset(50)],
    totalCount: 51,
    nextOffset: null,
  };
}

function stylePage(): ConsumerReleaseStylePageV1 {
  return {
    packageId,
    version,
    offset: 80,
    items: [style(80)],
    totalCount: 81,
    nextOffset: null,
  };
}

function styleDetail(
  selectedPath: string,
  offset = 0,
): ConsumerReleaseStyleDetailPageV1 {
  const source = offset === 0
    ? '.consumer { color: red; } /* normalized CSS page one */'
    : '.consumer { color: blue; } /* normalized CSS page two */';
  return {
    packageId,
    version,
    path: selectedPath,
    page: {
      offset,
      source,
      totalLength: styleNextOffset + source.length,
      totalByteLength: 65_600,
      nextOffset: offset === 0 ? styleNextOffset : null,
    },
  };
}

const regexEntrySource = JSON.stringify({
  id: '00000000-0000-4000-8000-000000000001',
  scriptName: 'Complete structured settings',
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

function entryDetail(
  selectedEntryId: string,
  offset = 0,
): ConsumerReleaseEntrySourceDetail {
  const source = offset === 0 ? regexEntrySource : 'oversized entry tail';
  return {
    presentation: 'source',
    packageId,
    version,
    entryId: selectedEntryId,
    kind: 'regex',
    page: {
      offset,
      source,
      totalLength: regexEntrySource.length + 20,
      totalByteLength: new TextEncoder().encode(regexEntrySource).byteLength + 20,
      nextOffset: null,
    },
  };
}

function oversizedEntryDetail(
  selectedEntryId: string,
  offset = 0,
): ConsumerReleaseEntrySourceDetail {
  const detail = entryDetail(selectedEntryId, offset);
  return {
    ...detail,
    page: {
      ...detail.page,
      nextOffset: offset === 0 ? 1_024 : null,
    },
  };
}

function renderShowcase(
  key = `${packageId}@${version}`,
) {
  return render(
    <ReleaseShowcase
      key={key}
      packageId={packageId}
      version={version}
    />,
  );
}

async function section(heading: string): Promise<HTMLElement> {
  return screen.findByRole('region', { name: heading });
}

describe('ReleaseShowcase', () => {
  beforeAll(async () => {
    // Compile the real Markdown renderer before DOM wait timers start.
    await import('@daoyuan/registry/ui/SafeReadme');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    releaseContent.open.mockReset();
    releaseContent.query.mockReset();
  });

  it('loads on mount and pages bounded verified views', async () => {
    // JSDOM has no layout; give the virtual gallery a visible viewport.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1024);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(160);
    releaseContent.open.mockResolvedValue(overview());
    releaseContent.query.mockImplementation(async (
      _packageId: string,
      _version: string,
      view: Readonly<{
        kind: string;
        offset: number;
        entryId?: string;
        path?: string;
      }>,
    ) => {
      if (view.kind === 'entries') {
        return { kind: 'entries', projection: entryPage() };
      }
      if (view.kind === 'assets') {
        return { kind: 'assets', projection: assetPage() };
      }
      if (view.kind === 'entry-detail' && view.entryId) {
        return {
          kind: 'entry-detail',
          projection: entryDetail(view.entryId),
        };
      }
      if (view.kind === 'styles') {
        return { kind: 'styles', projection: stylePage() };
      }
      if (view.kind === 'style-detail' && view.path) {
        return {
          kind: 'style-detail',
          projection: styleDetail(view.path, view.offset),
        };
      }
      throw new Error('Unexpected content view');
    });

    renderShowcase();

    expect(releaseContent.open).toHaveBeenCalledWith(packageId, version, {
      signal: expect.any(AbortSignal),
    });
    await screen.findByRole('heading', { name: 'Verified README' });

    // Mounting automatically completes the asset collection: 50 overview items out of 51 total.
    // The component reads the remaining page without manual pagination.
    const assetsSection = await section("Image assets");
    await waitFor(() => {
      expect(releaseContent.query).toHaveBeenCalledWith(
        packageId,
        version,
        { kind: 'assets', offset: 50 },
        { signal: expect.any(AbortSignal) },
      );
    });
    fireEvent.click(await within(assetsSection).findByRole('button', {
      name: 'Asset 0',
    }));
    const imageDialog = await screen.findByRole('dialog', { name: 'Asset 0' });
    // The final thumbnail is outside the virtual window, but its loaded image
    // must still be reachable through the gallery's lightbox.
    for (let index = 0; index < 50; index += 1) {
      fireEvent.keyDown(imageDialog, { key: 'ArrowRight' });
    }
    expect(imageDialog).toHaveAccessibleName('Asset 50');
    expect(within(imageDialog).getByRole('img', { name: 'Asset 50' })).toBeInTheDocument();
    expect(within(imageDialog).getByRole('button', { name: "Next image" }))
      .toBeDisabled();
    fireEvent.click(within(imageDialog).getByRole('button', {
      name: "Close image preview",
    }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(within(assetsSection).queryByRole('button', { name: "Next page" }))
      .not.toBeInTheDocument();

    const entriesSection = await section("Entries");
    fireEvent.click(within(entriesSection).getByRole('button', {
      name: /^Entry 0/,
    }));
    const entryDialog = await screen.findByRole('dialog', {
      name: 'Complete structured settings',
    });
    expect(within(entryDialog).getByRole('heading', {
      name: 'Complete structured settings',
    })).toBeInTheDocument();
    expect(releaseContent.query).toHaveBeenCalledWith(
      packageId,
      version,
      { kind: 'entry-detail', entryId: entryId(0), offset: 0 },
      { signal: expect.any(AbortSignal) },
    );
    expect(within(entryDialog).getByText('/consumer/gi')).toBeInTheDocument();
    expect(within(entryDialog).getByText(/User input/)).toBeInTheDocument();
    expect(screen.queryByText(/"placement"/)).not.toBeInTheDocument();

    fireEvent.click(within(entriesSection).getByRole('button', {
      name: "Next page",
    }));
    await screen.findByText('Entry 80');
    expect(releaseContent.query).toHaveBeenCalledWith(
      packageId,
      version,
      { kind: 'entries', offset: 80 },
      { signal: expect.any(AbortSignal) },
    );

    const stylesSection = await section("Styles");
    fireEvent.click(within(stylesSection).getByRole('button', {
      name: new RegExp(style(0).path),
    }));
    const styleDialog = await screen.findByRole('dialog', {
      name: style(0).path,
    });
    await within(styleDialog).findByText(/color: red/);
    expect(releaseContent.query).toHaveBeenCalledWith(
      packageId,
      version,
      { kind: 'style-detail', path: style(0).path, offset: 0 },
      { signal: expect.any(AbortSignal) },
    );

    fireEvent.click(within(styleDialog).getByRole('button', {
      name: "Next section",
    }));
    await within(styleDialog).findByText(/color: blue/);
    expect(releaseContent.query).toHaveBeenCalledWith(
      packageId,
      version,
      {
        kind: 'style-detail',
        path: style(0).path,
        offset: styleNextOffset,
      },
      { signal: expect.any(AbortSignal) },
    );

    fireEvent.click(within(styleDialog).getByRole('button', {
      name: "Previous section",
    }));
    await within(styleDialog).findByText(/color: red/);
    expect(releaseContent.query).toHaveBeenLastCalledWith(
      packageId,
      version,
      { kind: 'style-detail', path: style(0).path, offset: 0 },
      { signal: expect.any(AbortSignal) },
    );

    fireEvent.click(within(stylesSection).getByRole('button', {
      name: "Next page",
    }));
    await within(stylesSection).findByText(style(80).path);
    expect(screen.queryByRole('dialog', { name: style(0).path }))
      .not.toBeInTheDocument();
    expect(screen.queryByText(/color: red/)).not.toBeInTheDocument();
    expect(releaseContent.query).toHaveBeenCalledWith(
      packageId,
      version,
      { kind: 'styles', offset: 80 },
      { signal: expect.any(AbortSignal) },
    );
  });

  it('opens entry previews in a dialog and closes back to the list', async () => {
    releaseContent.open.mockResolvedValue(overview());
    type EntryDetailResult = Readonly<{
      kind: 'entry-detail';
      projection: ConsumerReleaseEntryDetailPageV1;
    }>;
    let resolveDetail: ((result: EntryDetailResult) => void) | undefined;
    const detailRequest = new Promise<EntryDetailResult>((resolve) => {
      resolveDetail = resolve;
    });
    let deferNextDetail = true;
    releaseContent.query.mockImplementation((
      _packageId: string,
      _version: string,
      view: Readonly<{ kind: string; entryId?: string }>,
    ) => {
      if (view.kind === 'entry-detail' && view.entryId) {
        if (deferNextDetail) {
          deferNextDetail = false;
          return detailRequest;
        }
        return Promise.resolve({
          kind: 'entry-detail' as const,
          projection: entryDetail(view.entryId),
        });
      }
      return Promise.reject(new Error('Unexpected content view'));
    });

    renderShowcase();
    const entriesSection = await section("Entries");
    const firstTrigger = within(entriesSection).getByRole('button', {
      name: /^Entry 0/,
    });
    firstTrigger.focus();
    fireEvent.click(firstTrigger);

    await waitFor(() => {
      expect(firstTrigger).toHaveAttribute('aria-disabled', 'true');
    });
    expect(firstTrigger).not.toBeDisabled();
    expect(firstTrigger).toHaveFocus();

    await act(async () => {
      resolveDetail?.({
        kind: 'entry-detail',
        projection: entryDetail(entryId(0)),
      });
      await detailRequest;
    });

    const dialog = await screen.findByRole('dialog', {
      name: 'Complete structured settings',
    });
    expect(within(dialog).getByText('/consumer/gi')).toBeInTheDocument();

    // Closing returns to the list without a leftover detail section; the next item can open immediately.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close details' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(firstTrigger).toHaveFocus();

    fireEvent.click(within(entriesSection).getByRole('button', {
      name: /^Entry 1(?!\d)/u,
    }));
    expect(await screen.findByRole('dialog', {
      name: 'Complete structured settings',
    })).toBeInTheDocument();
  });

  it('falls back to the paged source view for oversized entries', async () => {
    releaseContent.open.mockResolvedValue(overview());
    releaseContent.query.mockImplementation(async (
      _packageId: string,
      _version: string,
      view: Readonly<{ kind: string; offset: number; entryId?: string }>,
    ) => {
      if (view.kind === 'entry-detail' && view.entryId) {
        return {
          kind: 'entry-detail',
          projection: oversizedEntryDetail(view.entryId, view.offset),
        };
      }
      throw new Error('Unexpected content view');
    });

    renderShowcase();
    const entriesSection = await section("Entries");
    fireEvent.click(within(entriesSection).getByRole('button', {
      name: /^Entry 0/,
    }));

    const fallbackDialog = await screen.findByRole('dialog', { name: 'Entry 0' });
    await within(fallbackDialog).findByText(/"scriptName"/);
    expect(within(fallbackDialog).getByText(/Entry source/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Complete structured settings' }))
      .not.toBeInTheDocument();

    fireEvent.click(within(fallbackDialog).getByRole('button', { name: "Next section" }));
    await screen.findByText('oversized entry tail');
    expect(releaseContent.query).toHaveBeenLastCalledWith(
      packageId,
      version,
      { kind: 'entry-detail', entryId: entryId(0), offset: 1_024 },
      { signal: expect.any(AbortSignal) },
    );
  });

  it('aborts in-flight opens across route-key remount and final unmount', async () => {
    const requestSignals: AbortSignal[] = [];
    releaseContent.open.mockImplementation((
      _packageId: string,
      _version: string,
      options: Readonly<{ signal?: AbortSignal }>,
    ) => {
      if (options.signal) requestSignals.push(options.signal);
      return new Promise<ConsumerReleaseContentV1>(() => undefined);
    });
    const view = renderShowcase();
    await waitFor(() => expect(requestSignals).toHaveLength(1));

    view.rerender(
      <ReleaseShowcase
        key={`${packageId}@2.0.0`}
        packageId={packageId}
        version="2.0.0"
      />,
    );
    expect(requestSignals[0]?.aborted).toBe(true);
    await waitFor(() => expect(requestSignals).toHaveLength(2));
    expect(releaseContent.open).toHaveBeenCalledTimes(2);

    view.unmount();

    expect(requestSignals[1]?.aborted).toBe(true);
  });

  it.each([
    {
      heading: "Entries",
      firstName: /^Entry 0/u,
      nextName: 'Entry 80',
      page: { kind: 'entries', projection: entryPage() },
      detail: { kind: 'entry-detail', projection: entryDetail(entryId(0)) },
      staleText: /Complete structured settings/u,
    },
    {
      heading: "Styles",
      firstName: new RegExp(style(0).path, 'u'),
      nextName: style(80).path,
      page: { kind: 'styles', projection: stylePage() },
      detail: { kind: 'style-detail', projection: styleDetail(style(0).path) },
      staleText: /color: red/u,
    },
  ] as const)('aborts and ignores stale $heading detail after its inventory page changes', async (fixture) => {
    let resolveDetail!: (value: typeof fixture.detail) => void;
    let detailSignal: AbortSignal | undefined;
    releaseContent.open.mockResolvedValue(overview());
    releaseContent.query.mockImplementation((
      _packageId: string,
      _version: string,
      view: Readonly<{ kind: string }>,
      options: Readonly<{ signal?: AbortSignal }>,
    ) => {
      if (view.kind === fixture.detail.kind) {
        detailSignal = options.signal;
        return new Promise((resolve) => { resolveDetail = resolve; });
      }
      if (view.kind === fixture.page.kind) return Promise.resolve(fixture.page);
      throw new Error('Unexpected content view');
    });
    renderShowcase();
    const inventory = await section(fixture.heading);

    fireEvent.click(within(inventory).getByRole('button', { name: fixture.firstName }));
    await waitFor(() => expect(detailSignal).toBeInstanceOf(AbortSignal));
    fireEvent.click(within(inventory).getByRole('button', { name: "Next page" }));
    await within(inventory).findByText(fixture.nextName);
    expect(detailSignal?.aborted).toBe(true);

    await act(async () => {
      resolveDetail(fixture.detail);
      await Promise.resolve();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(fixture.staleText)).not.toBeInTheDocument();
  });

  it('replaces a pending entry preview with one style dialog', async () => {
    type EntryDetailResult = Readonly<{
      kind: 'entry-detail';
      projection: ConsumerReleaseEntryDetailPageV1;
    }>;
    type StyleDetailResult = Readonly<{
      kind: 'style-detail';
      projection: ConsumerReleaseStyleDetailPageV1;
    }>;
    let resolveEntryDetail!: (value: EntryDetailResult) => void;
    let resolveStyleDetail!: (value: StyleDetailResult) => void;
    let entryDetailSignal: AbortSignal | undefined;
    releaseContent.open.mockResolvedValue(overview());
    releaseContent.query.mockImplementation((
      _packageId: string,
      _version: string,
      view: Readonly<{
        kind: string;
        entryId?: string;
        path?: string;
      }>,
      options: Readonly<{ signal?: AbortSignal }>,
    ) => {
      if (view.kind === 'assets') {
        return Promise.resolve({ kind: 'assets' as const, projection: assetPage() });
      }
      if (view.kind === 'entry-detail' && view.entryId) {
        entryDetailSignal = options.signal;
        return new Promise<EntryDetailResult>((resolve) => {
          resolveEntryDetail = resolve;
        });
      }
      if (view.kind === 'style-detail' && view.path) {
        return new Promise<StyleDetailResult>((resolve) => {
          resolveStyleDetail = resolve;
        });
      }
      return Promise.reject(new Error('Unexpected content view'));
    });
    renderShowcase();
    const entriesSection = await section("Entries");
    const stylesSection = await section("Styles");
    const entryTrigger = within(entriesSection).getByRole('button', {
      name: /^Entry 0/,
    });
    const styleTrigger = within(stylesSection).getByRole('button', {
      name: new RegExp(style(0).path),
    });

    entryTrigger.focus();
    fireEvent.click(entryTrigger);
    await waitFor(() => expect(entryDetailSignal).toBeInstanceOf(AbortSignal));

    styleTrigger.focus();
    fireEvent.click(styleTrigger);
    await waitFor(() => expect(entryDetailSignal?.aborted).toBe(true));

    await act(async () => {
      resolveEntryDetail({
        kind: 'entry-detail',
        projection: entryDetail(entryId(0)),
      });
      resolveStyleDetail({
        kind: 'style-detail',
        projection: styleDetail(style(0).path),
      });
      await Promise.resolve();
    });

    const styleDialog = await screen.findByRole('dialog', {
      name: style(0).path,
    });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.queryByRole('dialog', {
      name: 'Complete structured settings',
    })).not.toBeInTheDocument();

    fireEvent.click(within(styleDialog).getByRole('button', {
      name: 'Close details',
    }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(styleTrigger).toHaveFocus();
  });

  it('aborts a pending CSS detail when the release view unmounts', async () => {
    let detailSignal: AbortSignal | undefined;
    releaseContent.open.mockResolvedValue(overview());
    releaseContent.query.mockImplementation((
      _packageId: string,
      _version: string,
      view: Readonly<{ kind: string }>,
      options: Readonly<{ signal?: AbortSignal }>,
    ) => {
      if (view.kind !== 'style-detail') {
        throw new Error('Unexpected content view');
      }
      detailSignal = options.signal;
      return new Promise(() => undefined);
    });
    const view = renderShowcase();
    const stylesSection = await section("Styles");
    fireEvent.click(within(stylesSection).getByRole('button', {
      name: new RegExp(style(0).path),
    }));
    await waitFor(() => expect(detailSignal).toBeInstanceOf(AbortSignal));

    view.unmount();

    expect(detailSignal?.aborted).toBe(true);
  });

  it('recovers a content error against an accepted last-known-good Index', async () => {
    releaseContent.open
      .mockRejectedValueOnce(new Error('private transport detail'))
      .mockResolvedValueOnce(overview());
    renderShowcase();

    await screen.findByRole('alert');
    expect(document.body).not.toHaveTextContent('private transport detail');

    fireEvent.click(screen.getByRole('button', { name: "Read again" }));
    await screen.findByRole('heading', { name: 'Verified README' });
    expect(releaseContent.open).toHaveBeenCalledTimes(2);
  });

  it('requires a page refresh when the pinned Registry generation expires', async () => {
    releaseContent.open.mockRejectedValue(
      new ReleaseContentError('SNAPSHOT_EXPIRED'),
    );
    renderShowcase();

    expect(await screen.findByText(/Refresh the page to continue/))
      .toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Read again" }))
      .not.toBeInTheDocument();
    expect(releaseContent.open).toHaveBeenCalledTimes(1);
  });

  it('keeps verified overview content when one LKG detail query fails', async () => {
    releaseContent.open.mockResolvedValue(overview());
    releaseContent.query.mockRejectedValue(
      new Error('private query transport detail'),
    );
    renderShowcase();
    await screen.findByRole('heading', { name: 'Verified README' });

    fireEvent.click(screen.getByRole('button', {
      name: /^Entry 0/,
    }));

    await screen.findByRole('alert');
    expect(screen.getByRole('heading', { name: 'Verified README' }))
      .toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('private query transport detail');
    expect(screen.getByText(/This section could not be loaded/))
      .toBeInTheDocument();
  });

  it('keeps a yanked document readable while the release view carries the notice', async () => {
    releaseContent.open.mockResolvedValue(overview('yanked'));
    renderShowcase();

    await screen.findByRole('heading', { name: 'Verified README' });
    expect(document.body).not.toHaveTextContent("Install");
  });
});


describe('opening presets in release showcase', () => {
  beforeEach(() => { releaseContent.open.mockReset(); releaseContent.query.mockReset(); });
  it('shows preset details after runtime entries and restores focus on close', async () => {
    const presetId = entryId(0);
    const preset = { displayName: '失忆的小琳狐', scope: 'complete' as const, values: {
      mode: 'simple' as const,
      protagonist: { name: '小琳狐', identity: '失去记忆的狐族旅人', spiritRoot: '木灵根', techniques: [{ name: '归元诀', description: '凝气归元', proficiency: 0 }], fortunes: [{ name: '旧梦', description: '梦中有人呼唤' }] },
      companions: [{ name: '勇敢妞妞', personality: '勇敢而执着' }],
      opening: { kind: 'generated' as const, scene: '在青丘山脚醒来。' },
    } };
    releaseContent.open.mockResolvedValue({ ...overview(), openingPresets: [{ entryId: presetId, displayName: preset.displayName, scope: preset.scope }] });
    releaseContent.query.mockResolvedValue({ kind: 'entry-detail', projection: { packageId, version, entryId: presetId, presentation: 'opening-preset', preset } });
    renderShowcase();
    const section = await screen.findByRole('region', { name: "Opening presets" });
    expect(screen.getByRole('region', { name: "Entries" }).compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('region', { name: "Styles" }).compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const trigger = within(section).getByRole('button', { name: /失忆的小琳狐/ });
    trigger.focus(); fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: preset.displayName });
    expect(dialog).toHaveTextContent('木灵根');
    expect(dialog).toHaveTextContent('归元诀');
    expect(dialog).toHaveTextContent('梦中有人呼唤');
    expect(dialog).toHaveTextContent('勇敢而执着');
    expect(dialog).toHaveTextContent('在青丘山脚醒来');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close details' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });
});

describe('ReleaseShowcase Wiki embeds', () => {
  const embedPath = (id: string) => `/embed/characters/workshop/${id.slice('entry_'.length)}`;

  function embedOverview(): ConsumerReleaseContentV1 {
    const kinds = ['character', 'worldbook', 'regex'] as const;
    const items = kinds.map((kind, ordinal) => ({ ...entry(ordinal), kind }));
    return { ...overview(), entries: { items, totalCount: items.length, truncated: false } };
  }

  function renderWithEmbeds(resolve: ConsumerEntryEmbedResolver) {
    const useEntryWikiEmbed = vi.fn((_packageId: string, _version: string) => resolve);
    const actions: ConsumerRegistryActions = {
      slots: {
        DirectoryPackageAction: () => null,
        DirectoryPackageStatus: () => null,
        ExactReleaseAction: () => null,
        RegistryStatus: () => null,
        UnavailablePackageAction: () => null,
        useEntryWikiEmbed,
      },
      installedPackageIds: new Set<string>(),
      isPackageUpdatable: () => false,
    };
    render(
      <ConsumerRegistryActionsContext.Provider value={actions}>
        <ReleaseShowcase packageId={packageId} version={version} />
      </ConsumerRegistryActionsContext.Provider>,
    );
    return useEntryWikiEmbed;
  }

  async function open(label: string): Promise<void> {
    fireEvent.click(within(await section('Entries')).getByRole('button', { name: new RegExp(`^${label}`, 'u') }));
  }

  function rawPreviewRequests(): string[] {
    return releaseContent.query.mock.calls
      .map((call) => call[2] as Readonly<{ kind: string; entryId?: string }>)
      .filter((view) => view.kind === 'entry-detail')
      .map((view) => view.entryId!);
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
    releaseContent.open.mockReset();
    releaseContent.query.mockReset();
    releaseContent.open.mockResolvedValue(embedOverview());
    // Raw previews never settle: these cases only observe which one is asked for.
    releaseContent.query.mockReturnValue(new Promise(() => undefined));
  });

  it.each([['Entry 0'], ['Entry 1']])(
    'opens the Wiki embed of %s, a documented character or worldbook entry, instead of the raw preview',
    async (label) => {
      const useEntryWikiEmbed = renderWithEmbeds(embedPath);

      await open(label);

      const frame = screen.getByTitle<HTMLIFrameElement>(label);
      expect(new URL(frame.src).pathname).toBe(embedPath(entryId(Number(label.at(-1)))));
      expect(useEntryWikiEmbed).toHaveBeenCalledWith(packageId, version);
      expect(rawPreviewRequests()).toEqual([]);
    },
  );

  it('keeps the raw preview for a kind the Wiki does not document', async () => {
    const resolve = vi.fn(embedPath);
    renderWithEmbeds(resolve);

    await open('Entry 2');

    expect(screen.queryByTitle('Entry 2')).not.toBeInTheDocument();
    expect(resolve).not.toHaveBeenCalled();
    expect(rawPreviewRequests()).toEqual([entryId(2)]);
  });

  it('keeps the raw preview for an entry without a document for this release', async () => {
    renderWithEmbeds(() => null);

    await open('Entry 0');

    expect(screen.queryByTitle('Entry 0')).not.toBeInTheDocument();
    expect(rawPreviewRequests()).toEqual([entryId(0)]);
  });

  it('closes the embed when it asks to, without a raw preview', async () => {
    renderWithEmbeds(embedPath);
    await open('Entry 0');

    postFromFrame(screen.getByTitle('Entry 0'), createEmbedCloseMessage());

    expect(screen.queryByTitle('Entry 0')).not.toBeInTheDocument();
    expect(rawPreviewRequests()).toEqual([]);
  });

  it('falls back to the raw preview of an entry the embed cannot show, and keeps it', async () => {
    // A failed raw preview leaves the entry openable again.
    releaseContent.query.mockRejectedValue(new Error('Preview unavailable'));
    renderWithEmbeds(embedPath);
    await open('Entry 0');

    postFromFrame(screen.getByTitle('Entry 0'), createEmbedErrorMessage('Wiki embed failed', '/embed/error'));

    expect(screen.queryByTitle('Entry 0')).not.toBeInTheDocument();
    expect(rawPreviewRequests()).toEqual([entryId(0)]);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await act(() => open('Entry 0'));
    expect(screen.queryByTitle('Entry 0')).not.toBeInTheDocument();
    expect(rawPreviewRequests()).toEqual([entryId(0), entryId(0)]);
  });
});
