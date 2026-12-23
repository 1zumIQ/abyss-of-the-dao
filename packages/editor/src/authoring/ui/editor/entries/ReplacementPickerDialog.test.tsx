/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';

import type { RegistryTarget } from '@daoyuan/registry/domain/contracts';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { messages } from './messages';
import type { EntryListItem } from './entry-collection';
import { ReplacementPickerDialog } from './ReplacementPickerDialog';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, 'en', key, parameters);

const api = vi.hoisted(() => ({
  searchRegistryTargets: vi.fn(),
  listReplacementTargets: vi.fn(),
}));
vi.mock('../../api/relations', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/relations')>(),
  searchRegistryTargets: api.searchRegistryTargets,
}));
vi.mock('../../api/replacements', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/replacements')>(),
  listReplacementTargets: api.listReplacementTargets,
}));

const clock = installEffectTestClock();

function core(): RegistryTarget {
  return {
    kind: 'core', targetId: 'daoyuan.core', availableVersions: ['5.7.0', '5.6.0'],
    availableVersionsTruncated: false, knownCoreDependencyPath: [],
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  api.searchRegistryTargets.mockResolvedValue([core()]);
  api.listReplacementTargets.mockImplementation(async (ownerId: string, ownerVersion: string) => ({
    ownerId,
    ownerVersion,
    entries: [
      { entryId: 'daoyuan.worldbook.xuantian', kind: 'worldbook', label: '玄天' },
      { entryId: 'daoyuan.regex.workshop_slot_1', kind: 'regex', label: 'Workshop slot 1' },
    ],
  }));
});

function renderPicker(props: Partial<Parameters<typeof ReplacementPickerDialog>[0]> = {}) {
  const onPick = vi.fn(async () => undefined);
  const onOpenReplacement = vi.fn();
  render(
    <clock.Provider>
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false, dedupingInterval: 0 }}>
        <ReplacementPickerDialog
          scriptEditingEnabled
          open
          creating={false}
          replacements={[]}
          onOpenChange={vi.fn()}
          onOpenReplacement={onOpenReplacement}
          onPick={onPick}
          {...props}
        />
      </SWRConfig>
    </clock.Provider>,
  );
  return { onPick, onOpenReplacement };
}

describe('ReplacementPickerDialog', () => {
  it('tells a failed package search from one without matches', async () => {
    api.searchRegistryTargets.mockRejectedValue(new WorkshopDataError('request-failed', 'offline'));
    renderPicker();
    await clock.advance(500);

    const alert = await screen.findByRole('alert');
    expect(screen.queryByText(t('replacementpicker.noOwners'))).toBeNull();

    api.searchRegistryTargets.mockResolvedValue([core()]);
    fireEvent.click(within(alert).getByRole('button', { name: t('replacemententry.retry') }));

    expect(await screen.findByRole('button', { name: /DaoYuan Core/u })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('chooses a core entry of an exact version by its stable identity', async () => {
    // No typing delays: only the search debounce runs on the Effect test clock.
    const user = userEvent.setup({ delay: null });
    const { onPick } = renderPicker();
    await clock.advance(500);

    expect(await screen.findByRole('button', { name: /DaoYuan Core/u })).toHaveAttribute('aria-pressed', 'true');
    const version = screen.getByRole('combobox', { name: t('replacementpicker.version') });
    await waitFor(() => expect(version).toHaveValue('5.7.0'));
    await user.selectOptions(version, '5.6.0');
    await waitFor(() => expect(api.listReplacementTargets).toHaveBeenCalledWith('daoyuan.core', '5.6.0'));

    const confirm = screen.getByRole('button', { name: t('replacementpicker.confirm') });
    expect(confirm).toBeDisabled();
    await user.type(await screen.findByRole('searchbox', { name: t('replacementpicker.entrySearchLabel') }), 'slot');
    const entries = screen.getByRole('radiogroup', { name: t('replacementpicker.entryList') });
    expect(within(entries).getAllByRole('radio')).toHaveLength(1);
    await user.click(within(entries).getByRole('radio', { name: /Workshop slot 1/u }));
    expect(screen.getByText(t('replacementpicker.pinnedTo', {
      value1: 'daoyuan.regex.workshop_slot_1',
      value2: 'DaoYuan Core',
      value3: '5.6.0',
    }))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t('replacementpicker.confirmNamed', { value1: 'Workshop slot 1' }) }));

    expect(onPick).toHaveBeenCalledWith({
      type: 'regex',
      target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.workshop_slot_1' },
      ownerVersion: '5.6.0',
    });
  });

  it('opens the existing change instead of picking an entry the draft already changes', async () => {
    const user = userEvent.setup({ delay: null });
    const { onPick, onOpenReplacement } = renderPicker({
      replacements: [{
        entryId: 'draft-change-1',
        type: 'worldbook',
        operation: 'replace',
        target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.xuantian' },
      } as unknown as EntryListItem],
    });
    await clock.advance(500);

    const open = await screen.findByRole('button', { name: t('replacementpicker.openChange', { value1: '玄天' }) });
    expect(open).toHaveTextContent(t('replacementpicker.changed'));
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    await user.click(open);

    expect(onOpenReplacement).toHaveBeenCalledWith('draft-change-1');
    expect(onPick).not.toHaveBeenCalled();
  });

  it('filters the entries by type from the menu inside the search field', async () => {
    const user = userEvent.setup({ delay: null });
    renderPicker();
    await clock.advance(500);

    await screen.findByRole('radiogroup', { name: t('replacementpicker.entryList') });
    await user.click(screen.getByRole('button', { name: t('replacementpicker.filterByType') }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Worldbook · 1' }));

    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByRole('radio', { name: /玄天/u })).toBeInTheDocument();
    expect(screen.getByText(t('browser.countOf', { value1: '1', value2: '2' }))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('browser.typeIs', { value1: 'Worldbook' }) })).toBeInTheDocument();
  });

  it('focuses the entry search with "/" from outside a text field', async () => {
    const user = userEvent.setup({ delay: null });
    renderPicker();
    await clock.advance(500);

    (await screen.findAllByRole('radio'))[0]!.focus();
    await user.keyboard('/');

    const entrySearch = screen.getByRole('searchbox', { name: t('replacementpicker.entrySearchLabel') });
    expect(entrySearch).toHaveFocus();
    expect(entrySearch).toHaveValue('');
  });
});
