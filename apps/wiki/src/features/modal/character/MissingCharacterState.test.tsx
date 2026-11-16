import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VERSION_LABELS, type VersionKey } from '@daoyuan/content/versioning';

import { MissingCharacterState, missingCharacterVersionTrack } from './MissingCharacterState';

// The version switch has its own tests; here it only has to render.
vi.mock('./ModalVersionSelect', () => ({
  ModalVersionSelect: ({ version }: { version: VersionKey }) => <span>{VERSION_LABELS[version]}</span>,
}));

const AVAILABLE: VersionKey[] = ['v50', 'v51', 'v52', 'v53', 'v54', 'v55'];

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
    ]);
  });
});

describe('MissingCharacterState', () => {
  it('opens the latest, the first or any listed version with the entry', () => {
    const onVersionChange = vi.fn();
    render(
      <MissingCharacterState name="万璇玑" version="v49" availableVersions={AVAILABLE} onVersionChange={onVersionChange} />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('No lore for 万璇玑 in version 4.9');
    fireEvent.click(screen.getByRole('button', { name: /View 5\.5 entry/u }));
    fireEvent.click(screen.getByRole('button', { name: 'Start from 5.0' }));
    const track = screen.getByRole('list', { name: 'Versions with this entry' });
    fireEvent.click(within(track).getByRole('button', { name: 'Open 万璇玑 in 5.2' }));
    expect(onVersionChange.mock.calls).toEqual([['v55'], ['v50'], ['v52']]);
    // The open version is marked, not offered.
    expect(within(track).queryByRole('button', { name: /in 4\.9/u })).toBeNull();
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

    expect(document.querySelector('.c-missing-state__alias')).toHaveTextContent('万宝楼大小姐, 内务堂主');
    expect(document.querySelector('.c-version-track__node[aria-current="true"]'))
      .toHaveAttribute('title', `${VERSION_LABELS.v49} · Not included`);
  });

  it('offers no versions when none has the entry', () => {
    render(<MissingCharacterState name="万璇玑" version="v49" availableVersions={[]} onVersionChange={vi.fn()} />);
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByRole('button', { name: /entry/u })).toBeNull();
  });
});
