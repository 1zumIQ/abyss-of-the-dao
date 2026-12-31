/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SWRConfig, useSWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopDraftResolutionPreviewV1 } from '@daoyuan/editor/authoring/domain';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { TooltipProvider } from '@daoyuan/ui/tooltip';

import { authoringDataKeys } from '../../data-keys';
import { messages } from './messages';
import { RelationsPreview } from './RelationsPreview';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);

const api = vi.hoisted(() => ({
  getDraftResolutionPreview: vi.fn(),
  searchRegistryTargets: vi.fn(),
}));
vi.mock('../../api/relations', () => api);

const draftId = 'fixture';
const packageId = 'mod:example.self';
type Preview = Pick<WorkshopDraftResolutionPreviewV1, 'revision' | 'resolvable' | 'compatibleCoreVersions' | 'attempts' | 'findings'>;
type Issue = Preview['findings'][number]['issue'];

/** A Draft that no Core admits, with one failed constraint. */
function unresolved(issue: Issue, coreVersions = ['5.2.0']): Preview {
  return {
    revision: 1, resolvable: false, compatibleCoreVersions: [], attempts: [],
    findings: [{ coreVersions, issue }],
  };
}

const resolvedPreview: Preview = {
  revision: 1,
  resolvable: true,
  compatibleCoreVersions: ['5.2.0'],
  attempts: [{
    coreVersion: '5.2.0',
    status: 'resolved',
    dependencyPath: [],
    dependencyDeclarations: [],
    loadOrder: [
      { id: 'daoyuan.core', kind: 'core' },
      { id: 'mod:example.fixture', kind: 'package' },
      { id: packageId, kind: 'package' },
    ],
  }],
  findings: [],
};

/** Each preview request takes the next queued response; later requests stay pending. */
const server = {
  responses: [] as Array<Preview | Error>,
};

let revalidate: () => Promise<void>;

function RevalidationHandle() {
  const { mutate } = useSWRConfig();
  revalidate = async () => {
    await mutate(authoringDataKeys.draftResolutionPreview(draftId, 1)).catch(() => undefined);
  };
  return null;
}

function view(revision: number | null): ReactNode {
  return (
    <>
      <RelationsPreview draftId={draftId} packageId={packageId} revision={revision} />
      <RevalidationHandle />
    </>
  );
}

function renderPreview(revision: number | null) {
  const wrapper = ({ children }: Readonly<{ children: ReactNode }>) => (
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false, dedupingInterval: 0 }}>
      <LocaleProvider><TooltipProvider>{children}</TooltipProvider></LocaleProvider>
    </SWRConfig>
  );
  return render(view(revision), { wrapper });
}

const coreResult = () => t('checks.compatibleCore');

beforeEach(() => {
  server.responses = [resolvedPreview];
  api.searchRegistryTargets.mockReset().mockResolvedValue([]);
  api.getDraftResolutionPreview.mockReset().mockImplementation(async () => {
    const next = server.responses.shift();
    if (next === undefined) return new Promise(() => {});
    if (next instanceof Error) throw next;
    return { draftId, version: { status: 'valid', value: '1.0.0' }, ...next };
  });
});

afterEach(() => { act(() => { setClientLocale('en'); }); });

describe('RelationsPreview', () => {
  it.each(['en', 'zh'] as const)('localizes resolver diagnostics in %s from structured targets and ranges', async (locale: Locale) => {
    const declaration = { declaredById: 'mod:pub.parent', targetId: 'mod:pub.child', range: '^2.0.0' };
    server.responses = [unresolved({
      code: 'DEPENDENCY_RANGE_UNSATISFIED', message: 'Private internal English resolver diagnostic',
      decisionTrail: [], dependencyPath: [], availableVersions: ['1.0.0'], declaration,
    })];
    act(() => { setClientLocale(locale); });
    renderPreview(1);

    expect(await screen.findByText(translate(messages, locale, 'DEPENDENCY_RANGE_UNSATISFIED', declaration))).toBeInTheDocument();
    expect(screen.queryByText('Private internal English resolver diagnostic')).not.toBeInTheDocument();
  });

  it.each(['en', 'zh'] as const)('names the release and retired components of an ineligible release in %s', async (locale: Locale) => {
    server.responses = [unresolved({
      code: 'RELEASE_INELIGIBLE', message: 'Private internal English resolver diagnostic',
      decisionTrail: [], dependencyPath: [], packageId: 'mod:pub.legacy', version: '1.2.0',
      componentIds: ['daoyuan.realm.immortal', 'daoyuan.regex.core.mvu.statusbar'],
    })];
    act(() => { setClientLocale(locale); });
    renderPreview(1);

    expect(await screen.findByText(translate(messages, locale, 'RELEASE_INELIGIBLE', {
      packageId: 'mod:pub.legacy',
      version: '1.2.0',
      components: 'daoyuan.realm.immortal · daoyuan.regex.core.mvu.statusbar',
    }))).toBeInTheDocument();
    expect(screen.queryByText('Private internal English resolver diagnostic')).not.toBeInTheDocument();
  });

  it('shows a failed constraint once, with every Core it blocks and the path that requires it', async () => {
    const declaration = { declaredById: 'mod:pub.child', targetId: 'mod:pub.parent', range: '^2.0.0' };
    const required = { declaredById: packageId, targetId: 'mod:pub.child', range: '^1.0.0' };
    server.responses = [unresolved({
      code: 'DEPENDENCY_RANGE_UNSATISFIED', message: 'Private internal English resolver diagnostic',
      decisionTrail: [], dependencyPath: [required, declaration], availableVersions: ['1.0.0'], declaration,
    }, ['5.6.0', '5.7.0'])];
    renderPreview(1);

    expect(await screen.findAllByText(t('DEPENDENCY_RANGE_UNSATISFIED', declaration))).toHaveLength(1);
    expect(screen.getByText(t('checks.coreIssues', { version: '5.7.0, 5.6.0' }))).toBeInTheDocument();
    expect(screen.getByText(t('checks.dependencyPath', {
      path: `${packageId} → mod:pub.child ^1.0.0 · mod:pub.child → mod:pub.parent ^2.0.0`,
    }))).toBeInTheDocument();
  });

  it('shows the checking state on the badge while results revalidate', async () => {
    renderPreview(1);
    await screen.findByText(t('checks.passed'));

    act(() => { void revalidate(); });

    expect(screen.getByText(t('checks.checking'))).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('mod:example.fixture')).toBeVisible();
  });

  it('keeps the load order once revalidation completes', async () => {
    server.responses = [resolvedPreview, resolvedPreview];
    renderPreview(1);
    await screen.findByText(t('checks.passed'));

    await act(async () => { await revalidate(); });

    expect(screen.getByText(t('checks.passed'))).toBeInTheDocument();
    expect(screen.getByText('mod:example.fixture')).toBeVisible();
  });

  it.each([2, null])('withdraws results when the current revision is %s', async (revision) => {
    const rendered = renderPreview(1);
    await screen.findByText(coreResult());

    rendered.rerender(view(revision));

    expect(screen.queryByText(coreResult())).not.toBeInTheDocument();
    expect(screen.queryByText(t('checks.loadOrder'))).not.toBeInTheDocument();
  });

  it('withdraws results when a recheck fails and offers a retry', async () => {
    server.responses = [resolvedPreview, new Error('Unavailable')];
    renderPreview(1);
    await screen.findByText(coreResult());

    await act(async () => { await revalidate(); });

    expect(screen.getByText(t('checks.unavailable'))).toBeInTheDocument();
    expect(screen.queryByText(coreResult())).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('checks.retry') })).toBeEnabled();
  });

  it('restores results when the retry succeeds', async () => {
    server.responses = [resolvedPreview, new Error('Unavailable'), resolvedPreview];
    renderPreview(1);
    await screen.findByText(coreResult());
    await act(async () => { await revalidate(); });

    fireEvent.click(screen.getByRole('button', { name: t('checks.retry') }));

    await waitFor(() => expect(screen.getByText(t('checks.passed'))).toBeInTheDocument());
    expect(screen.getByText(coreResult())).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('checks.retry') })).not.toBeInTheDocument();
  });

  it('lists the newest resolved load order with Core, declared ranges and this work', async () => {
    server.responses = [{
      revision: 1,
      resolvable: true,
      compatibleCoreVersions: ['5.2.0', '5.3.0'],
      findings: [],
      attempts: [5.2, 5.3].map((minor) => ({
        coreVersion: `5.${String(minor).split('.')[1]}.0`,
        status: 'resolved' as const,
        dependencyPath: [],
        dependencyDeclarations: [{ declaredById: packageId, targetId: 'mod:example.fixture', range: '^1.4.0' }],
        loadOrder: [
          { id: 'daoyuan.core', kind: 'core' as const },
          { id: 'mod:example.fixture', kind: 'package' as const },
          { id: packageId, kind: 'package' as const },
        ],
      })),
    }];
    renderPreview(1);

    expect(await screen.findByText('5.2.0 – 5.3.0')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      `1${t('target.daoyuanCore')}5.3.0`,
      '2mod:example.fixture^1.4.0',
      `3${t('checks.thisWork')}1.0.0`,
    ]);
  });
});
