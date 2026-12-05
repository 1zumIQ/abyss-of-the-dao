import { PUBLISHED_VERSION_KEYS, VERSION_LABELS, type VersionKey } from '@daoyuan/content/versioning';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { messages } from '../messages';

import { MissingCharacterState, missingCharacterVersionTrack } from './MissingCharacterState';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, 'en', key, parameters);

const AVAILABLE: VersionKey[] = ['v50', 'v51', 'v52', 'v53', 'v54', 'v55'];
const LATER_PUBLISHED_VERSIONS = PUBLISHED_VERSION_KEYS.slice(PUBLISHED_VERSION_KEYS.indexOf('v55') + 1);

afterEach(cleanup);

describe('missingCharacterVersionTrack', () => {
  it('runs from the open version to the latest, marking the first and latest versions with the entry', () => {
    expect(missingCharacterVersionTrack('v49', AVAILABLE)).toEqual([
      { version: 'v49', state: 'current', note: 'current' },
      { version: 'v50', state: 'available', note: 'first' },
      { version: 'v51', state: 'available', note: null },
      { version: 'v52', state: 'available', note: null },
      { version: 'v53', state: 'available', note: null },
      { version: 'v54', state: 'available', note: null },
      { version: 'v55', state: 'available', note: 'latest' },
      ...LATER_PUBLISHED_VERSIONS.map((version) => ({ version, state: 'absent', note: null })),
    ]);
  });

  it('starts at the first version with the entry when that is older than the open one', () => {
    const track = missingCharacterVersionTrack('v52', ['v50', 'v55']);
    expect(track.map(({ version, state }) => [version, state])).toEqual([
      ['v50', 'available'],
      ['v51', 'absent'],
      ['v52', 'current'],
      ['v53', 'absent'],
      ['v54', 'absent'],
      ['v55', 'available'],
      ...LATER_PUBLISHED_VERSIONS.map((version) => [version, 'absent']),
    ]);
  });
});

describe('MissingCharacterState', () => {
  it('opens the latest, the first or any listed version with the entry', () => {
    const onVersionChange = vi.fn();
    render(
      <MissingCharacterState name="万璇玑" version="v49" availableVersions={AVAILABLE} onVersionChange={onVersionChange} />,
    );

    expect(screen.getByRole('status')).toHaveTextContent(t('missingCharacterLore', { name: '万璇玑', version: '4.9' }));
    fireEvent.click(screen.getByRole('button', { name: t('viewVersionLore', { version: '5.5' }) }));
    fireEvent.click(screen.getByRole('button', { name: t('startFromVersion', { version: '5.0' }) }));
    const track = screen.getByRole('list', { name: t('versionsWithEntry') });
    fireEvent.click(within(track).getByRole('button', { name: t('openVersionEntry', { name: '万璇玑', version: '5.2' }) }));
    expect(onVersionChange.mock.calls).toEqual([['v55'], ['v50'], ['v52']]);
    // The open version is marked, not offered.
    expect(within(track).queryByRole('button', { name: t('openVersionEntry', { name: '万璇玑', version: '4.9' }) })).toBeNull();
  });

  it('names the character by the aliases of the versions that have it, and titles the open version', () => {
    render(
      <MissingCharacterState
        name="万璇玑"
        version="v49"
        availableVersions={['v50', 'v55'] as VersionKey[]}
        aliases={['万宝楼大小姐', '内务堂主']}
        onVersionChange={vi.fn()}
      />,
    );

    expect(screen.getByText(['万宝楼大小姐', '内务堂主'].join(t('aliasSeparator')))).toBeInTheDocument();
    const track = screen.getByRole('list', { name: t('versionsWithEntry') });
    expect(within(track).getByTitle(`${VERSION_LABELS.v49} · ${t('notIncluded')}`)).toHaveAttribute('aria-current', 'true');
  });

  it('offers no versions when none has the entry', () => {
    render(<MissingCharacterState name="万璇玑" version="v49" availableVersions={[]} onVersionChange={vi.fn()} />);
    expect(screen.queryByRole('list')).toBeNull();
    for (const version of Object.values(VERSION_LABELS)) {
      expect(screen.queryByRole('button', { name: t('viewVersionLore', { version }) })).toBeNull();
      expect(screen.queryByRole('button', { name: t('startFromVersion', { version }) })).toBeNull();
    }
  });
});
