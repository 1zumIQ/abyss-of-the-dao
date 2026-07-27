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
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  WorkshopConsumerReleaseContentError as ReleaseContentError,
} from '@/modules/registry/client';
import type {
  ConsumerReleaseAssetPageV1,
  ConsumerReleaseContentV1,
  ConsumerReleaseEntryDetailPageV1,
  ConsumerReleaseEntryPageV1,
  ConsumerReleaseStyleDetailPageV1,
  ConsumerReleaseStylePageV1,
} from '@/modules/registry/domain';

import { ConsumerReleaseDocument } from './ConsumerReleaseDocument';

const releaseContent = vi.hoisted(() => ({
  open: vi.fn(),
  query: vi.fn(),
}));

vi.mock('@/modules/registry/ui/client/session', () => ({
  useWorkshopConsumerRegistry: () => ({ releaseContent }),
}));

vi.mock('@daoyuan/ui/badge', () => ({
  Badge: ({ children }: Readonly<{ children: ReactNode }>) => <span>{children}</span>,
}));

const packageId = 'dlc:daoyuan.consumer_content';
const version = '1.0.0';
const styleNextOffset = 40_000;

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

function entryDetail(selectedEntryId: string): ConsumerReleaseEntryDetailPageV1 {
  const source = JSON.stringify({
    id: '00000000-0000-4000-8000-000000000001',
    scriptName: 'Complete structured settings',
    findRegex: '/consumer/gi',
    replaceString: 'verified body',
    placement: [1, 2],
    minDepth: 0,
    maxDepth: 9,
    markdownOnly: true,
    promptOnly: false,
  });
  return {
    packageId,
    version,
    entryId: selectedEntryId,
    kind: 'regex',
    defaultEnabled: true,
    page: {
      offset: 0,
      source,
      totalLength: source.length,
      totalByteLength: new TextEncoder().encode(source).byteLength,
      nextOffset: null,
    },
  };
}

describe('ConsumerReleaseDocument', () => {
  beforeEach(() => {
    releaseContent.open.mockReset();
    releaseContent.query.mockReset();
  });

  it('performs zero content I/O before intent, then pages bounded verified views', async () => {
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

    render(<ConsumerReleaseDocument packageId={packageId} version={version} />);

    expect(releaseContent.open).not.toHaveBeenCalled();
    expect(releaseContent.query).not.toHaveBeenCalled();
    expect(screen.queryByText('Verified README')).not.toBeInTheDocument();

    const openButton = screen.getByRole('button', {
      name: '查看完整内容',
    });
    expect(openButton).toHaveClass(
      'c-button',
      'c-button--outline',
      'c-button--sm',
    );
    fireEvent.click(openButton);
    await screen.findByRole('heading', { name: 'Verified README' });
    expect(releaseContent.open).toHaveBeenCalledWith(packageId, version, {
      signal: expect.any(AbortSignal),
    });

    const entriesSection = screen.getByRole('heading', {
      name: '条目清单',
    }).closest('section');
    if (!entriesSection) throw new TypeError('Expected entries section');
    fireEvent.click(within(entriesSection).getAllByRole('button', {
      name: '查看内容与设置',
    })[0]!);
    await screen.findByText(/Complete structured settings/);
    expect(releaseContent.query).toHaveBeenCalledWith(
      packageId,
      version,
      { kind: 'entry-detail', entryId: entryId(0), offset: 0 },
      { signal: expect.any(AbortSignal) },
    );
    expect(screen.getByText(/"placement":\[1,2\]/)).toBeInTheDocument();

    fireEvent.click(within(entriesSection).getByRole('button', {
      name: '下一页',
    }));
    await screen.findByText(entryId(80));
    expect(releaseContent.query).toHaveBeenCalledWith(
      packageId,
      version,
      { kind: 'entries', offset: 80 },
      { signal: expect.any(AbortSignal) },
    );

    const stylesSection = screen.getByRole('heading', {
      name: '样式',
    }).closest('section');
    if (!stylesSection) throw new TypeError('Expected styles section');
    fireEvent.click(within(stylesSection).getAllByRole('button', {
      name: '查看 CSS',
    })[0]!);
    await within(stylesSection).findByText(/color: red/);
    expect(releaseContent.query).toHaveBeenCalledWith(
      packageId,
      version,
      { kind: 'style-detail', path: style(0).path, offset: 0 },
      { signal: expect.any(AbortSignal) },
    );

    fireEvent.click(within(stylesSection).getByRole('button', {
      name: '下一段',
    }));
    await within(stylesSection).findByText(/color: blue/);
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

    fireEvent.click(within(stylesSection).getByRole('button', {
      name: '上一段',
    }));
    await within(stylesSection).findByText(/color: red/);
    expect(releaseContent.query).toHaveBeenLastCalledWith(
      packageId,
      version,
      { kind: 'style-detail', path: style(0).path, offset: 0 },
      { signal: expect.any(AbortSignal) },
    );

    fireEvent.click(within(stylesSection).getByRole('button', {
      name: '下一页',
    }));
    await within(stylesSection).findByText(style(80).path);
    expect(within(stylesSection).getByText('第 81 项')).toBeInTheDocument();
    expect(within(stylesSection).queryByText(/color: red/))
      .not.toBeInTheDocument();
    expect(releaseContent.query).toHaveBeenCalledWith(
      packageId,
      version,
      { kind: 'styles', offset: 80 },
      { signal: expect.any(AbortSignal) },
    );

    const assetsSection = screen.getByRole('heading', {
      name: '图片资源',
    }).closest('section');
    if (!assetsSection) throw new TypeError('Expected assets section');
    fireEvent.click(within(assetsSection).getByRole('button', {
      name: '下一页',
    }));
    await screen.findByText('Asset 50');
    expect(releaseContent.query).toHaveBeenCalledWith(
      packageId,
      version,
      { kind: 'assets', offset: 50 },
      { signal: expect.any(AbortSignal) },
    );
    expect(document.querySelector('[class~="c-btn"]')).toBeNull();
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveClass('c-button');
    }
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
    const view = render(
      <ConsumerReleaseDocument
        key={`${packageId}@${version}`}
        packageId={packageId}
        version={version}
      />,
    );
    fireEvent.click(screen.getByRole('button', {
      name: '查看完整内容',
    }));
    await waitFor(() => expect(requestSignals).toHaveLength(1));

    view.rerender(
      <ConsumerReleaseDocument
        key={`${packageId}@2.0.0`}
        packageId={packageId}
        version="2.0.0"
      />,
    );
    expect(requestSignals[0]?.aborted).toBe(true);
    expect(releaseContent.open).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', {
      name: '查看完整内容',
    }));
    await waitFor(() => expect(requestSignals).toHaveLength(2));

    view.unmount();

    expect(requestSignals[1]?.aborted).toBe(true);
  });

  it('invalidates a pending entry detail when its inventory page changes', async () => {
    let resolveDetail!: (value: Readonly<{
      kind: 'entry-detail';
      projection: ConsumerReleaseEntryDetailPageV1;
    }>) => void;
    let detailSignal: AbortSignal | undefined;
    releaseContent.open.mockResolvedValue(overview());
    releaseContent.query.mockImplementation((
      _packageId: string,
      _version: string,
      view: Readonly<{ kind: string; entryId?: string }>,
      options: Readonly<{ signal?: AbortSignal }>,
    ) => {
      if (view.kind === 'entry-detail' && view.entryId) {
        detailSignal = options.signal;
        return new Promise((resolve) => {
          resolveDetail = resolve;
        });
      }
      if (view.kind === 'entries') {
        return Promise.resolve({ kind: 'entries', projection: entryPage() });
      }
      throw new Error('Unexpected content view');
    });
    render(<ConsumerReleaseDocument packageId={packageId} version={version} />);
    fireEvent.click(screen.getByRole('button', {
      name: '查看完整内容',
    }));
    await screen.findByRole('heading', { name: '条目清单' });
    const entriesSection = screen.getByRole('heading', {
      name: '条目清单',
    }).closest('section');
    if (!entriesSection) throw new TypeError('Expected entries section');

    fireEvent.click(within(entriesSection).getAllByRole('button', {
      name: '查看内容与设置',
    })[0]!);
    await waitFor(() => expect(detailSignal).toBeInstanceOf(AbortSignal));
    fireEvent.click(within(entriesSection).getByRole('button', {
      name: '下一页',
    }));
    await screen.findByText(entryId(80));
    expect(detailSignal?.aborted).toBe(true);

    await act(async () => {
      resolveDetail({
        kind: 'entry-detail',
        projection: entryDetail(entryId(0)),
      });
      await Promise.resolve();
    });
    expect(screen.queryByText(/Complete structured settings/))
      .not.toBeInTheDocument();
  });

  it('aborts and ignores a stale CSS detail when its style page changes', async () => {
    let resolveStyleDetail!: (value: Readonly<{
      kind: 'style-detail';
      projection: ConsumerReleaseStyleDetailPageV1;
    }>) => void;
    let detailSignal: AbortSignal | undefined;
    releaseContent.open.mockResolvedValue(overview());
    releaseContent.query.mockImplementation((
      _packageId: string,
      _version: string,
      view: Readonly<{ kind: string; path?: string }>,
      options: Readonly<{ signal?: AbortSignal }>,
    ) => {
      if (view.kind === 'style-detail' && view.path) {
        detailSignal = options.signal;
        return new Promise((resolve) => {
          resolveStyleDetail = resolve;
        });
      }
      if (view.kind === 'styles') {
        return Promise.resolve({ kind: 'styles', projection: stylePage() });
      }
      throw new Error('Unexpected content view');
    });
    render(<ConsumerReleaseDocument packageId={packageId} version={version} />);
    fireEvent.click(screen.getByRole('button', {
      name: '查看完整内容',
    }));
    await screen.findByRole('heading', { name: '样式' });
    const stylesSection = screen.getByRole('heading', {
      name: '样式',
    }).closest('section');
    if (!stylesSection) throw new TypeError('Expected styles section');

    fireEvent.click(within(stylesSection).getAllByRole('button', {
      name: '查看 CSS',
    })[0]!);
    await waitFor(() => expect(detailSignal).toBeInstanceOf(AbortSignal));
    fireEvent.click(within(stylesSection).getByRole('button', {
      name: '下一页',
    }));
    await within(stylesSection).findByText(style(80).path);
    expect(detailSignal?.aborted).toBe(true);

    await act(async () => {
      resolveStyleDetail({
        kind: 'style-detail',
        projection: styleDetail(style(0).path),
      });
      await Promise.resolve();
    });
    expect(within(stylesSection).queryByText(/color: red/))
      .not.toBeInTheDocument();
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
    const view = render(
      <ConsumerReleaseDocument packageId={packageId} version={version} />,
    );
    fireEvent.click(screen.getByRole('button', {
      name: '查看完整内容',
    }));
    await screen.findByRole('heading', { name: '样式' });
    fireEvent.click(screen.getAllByRole('button', { name: '查看 CSS' })[0]!);
    await waitFor(() => expect(detailSignal).toBeInstanceOf(AbortSignal));

    view.unmount();

    expect(detailSignal?.aborted).toBe(true);
  });

  it('recovers a content error against an accepted last-known-good Index', async () => {
    releaseContent.open
      .mockRejectedValueOnce(new Error('private transport detail'))
      .mockResolvedValueOnce(overview());
    render(<ConsumerReleaseDocument packageId={packageId} version={version} />);

    fireEvent.click(screen.getByRole('button', {
      name: '查看完整内容',
    }));
    await screen.findByRole('alert');
    expect(document.body).not.toHaveTextContent('private transport detail');

    fireEvent.click(screen.getByRole('button', { name: '重新读取' }));
    await screen.findByRole('heading', { name: 'Verified README' });
    expect(releaseContent.open).toHaveBeenCalledTimes(2);
  });

  it('requires a page refresh when the pinned Registry generation expires', async () => {
    releaseContent.open.mockRejectedValue(
      new ReleaseContentError('SNAPSHOT_EXPIRED'),
    );
    render(<ConsumerReleaseDocument packageId={packageId} version={version} />);

    fireEvent.click(screen.getByRole('button', {
      name: '查看完整内容',
    }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      '需刷新页面才能继续',
    );
    expect(screen.getByRole('button', { name: '内容已过期' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: '重新读取' }))
      .not.toBeInTheDocument();
    expect(releaseContent.open).toHaveBeenCalledTimes(1);
  });

  it('keeps verified overview content when one LKG detail query fails', async () => {
    releaseContent.open.mockResolvedValue(overview());
    releaseContent.query.mockRejectedValue(
      new Error('private query transport detail'),
    );
    render(<ConsumerReleaseDocument packageId={packageId} version={version} />);
    fireEvent.click(screen.getByRole('button', {
      name: '查看完整内容',
    }));
    await screen.findByRole('heading', { name: 'Verified README' });

    fireEvent.click(screen.getAllByRole('button', {
      name: '查看内容与设置',
    })[0]!);

    await screen.findByRole('alert');
    expect(screen.getByRole('heading', { name: 'Verified README' }))
      .toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('private query transport detail');
    expect(screen.getByText(/这部分内容暂时无法读取，其他内容仍可查看/))
      .toBeInTheDocument();
  });

  it('keeps a yanked document readable and labels it read-only', async () => {
    releaseContent.open.mockResolvedValue(overview('yanked'));
    render(<ConsumerReleaseDocument packageId={packageId} version={version} />);

    fireEvent.click(screen.getByRole('button', {
      name: '查看完整内容',
    }));

    await screen.findByText(/这个版本已撤回，以下内容仅供查看/);
    expect(document.body).not.toHaveTextContent('安装');
  });
});
