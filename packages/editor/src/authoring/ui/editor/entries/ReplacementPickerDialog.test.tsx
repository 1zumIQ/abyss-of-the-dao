/** @vitest-environment jsdom */

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';

import type { RegistryTarget } from '@daoyuan/registry/domain/contracts';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { messages } from './messages';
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

const draftId = '019f7920-0000-7000-8000-000000000001';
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
  api.listReplacementTargets.mockImplementation(async (_draftId: string, ownerId: string, ownerVersion: string) => ({
    ownerId,
    ownerVersion,
    entries: [
      { entryId: 'daoyuan.worldbook.xuantian', kind: 'worldbook', label: '玄天' },
      { entryId: 'daoyuan.regex.workshop_slot_1', kind: 'regex', label: 'Workshop slot 1' },
    ],
  }));
});

describe('ReplacementPickerDialog', () => {
  it('chooses a core entry of an exact version by its stable identity', async () => {
    // No typing delays: only the search debounce runs on the Effect test clock.
    const user = userEvent.setup({ delay: null });
    const onPick = vi.fn(async () => undefined);
    render(
      <clock.Provider>
        <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false, dedupingInterval: 0 }}>
          <ReplacementPickerDialog scriptEditingEnabled draftId={draftId} open creating={false} onOpenChange={vi.fn()} onPick={onPick} />
        </SWRConfig>
      </clock.Provider>,
    );
    await clock.advance(500);

    const version = await screen.findByRole('combobox', { name: t('replacementpicker.version') });
    await waitFor(() => expect(version).toHaveValue('5.7.0'));
    await user.selectOptions(version, '5.6.0');
    await waitFor(() => expect(api.listReplacementTargets).toHaveBeenCalledWith(draftId, 'daoyuan.core', '5.6.0'));

    await user.type(screen.getByRole('textbox', { name: t('replacementpicker.filter') }), 'slot');
    const entry = screen.getByRole('combobox', { name: t('replacementpicker.entry') });
    await waitFor(() => expect(entry).toHaveValue('daoyuan.regex.workshop_slot_1'));
    await user.click(screen.getByRole('button', { name: t('replacementpicker.confirm') }));

    expect(onPick).toHaveBeenCalledWith({
      type: 'regex',
      target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.workshop_slot_1' },
      ownerVersion: '5.6.0',
    });
  });
});
