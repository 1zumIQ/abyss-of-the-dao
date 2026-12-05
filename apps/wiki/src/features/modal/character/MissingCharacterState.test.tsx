import { PUBLISHED_VERSION_KEYS, VERSION_LABELS } from '@daoyuan/content/versioning';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { messages } from '../messages';

import { MissingCharacterState, missingCharacterVersionTrack } from './MissingCharacterState';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, 'en', key, parameters);

const [oldestVersion, firstWithEntry, missingVersion, middleWithEntry] = PUBLISHED_VERSION_KEYS;
const latestWithEntry = PUBLISHED_VERSION_KEYS.at(-2)!;
const newestVersion = PUBLISHED_VERSION_KEYS.at(-1)!;
const availableVersions = [latestWithEntry, firstWithEntry, middleWithEntry] as const;

afterEach(cleanup);

describe('missingCharacterVersionTrack', () => {
  it('runs through the newest published version even when it lacks the entry', () => {
    const track = missingCharacterVersionTrack(oldestVersion, availableVersions);

    expect(track.map(({ version }) => version)).toEqual(PUBLISHED_VERSION_KEYS);
    expect(track).toContainEqual({ version: oldestVersion, state: 'current', note: 'current' });
    expect(track).toContainEqual({ version: firstWithEntry, state: 'available', note: 'first' });
    expect(track).toContainEqual({ version: missingVersion, state: 'absent', note: null });
    expect(track).toContainEqual({ version: latestWithEntry, state: 'available', note: 'latest' });
    expect(track.at(-1)).toEqual({ version: newestVersion, state: 'absent', note: null });
  });

  it('starts at the first version with the entry when that is older than the open one', () => {
    const track = missingCharacterVersionTrack(missingVersion, availableVersions);

    expect(track[0]).toEqual({ version: firstWithEntry, state: 'available', note: 'first' });
    expect(track[1]).toEqual({ version: missingVersion, state: 'current', note: 'current' });
  });
});

describe('MissingCharacterState', () => {
  it('opens the latest, the first or any listed version with the entry', () => {
    const onVersionChange = vi.fn();
    render(
      <MissingCharacterState name="万璇玑" version={oldestVersion} availableVersions={availableVersions} onVersionChange={onVersionChange} />,
    );

    expect(screen.getByRole('status')).toHaveTextContent(t('missingCharacterLore', { name: '万璇玑', version: VERSION_LABELS[oldestVersion] }));
    fireEvent.click(screen.getByRole('button', { name: t('viewVersionLore', { version: VERSION_LABELS[latestWithEntry] }) }));
    fireEvent.click(screen.getByRole('button', { name: t('startFromVersion', { version: VERSION_LABELS[firstWithEntry] }) }));
    const track = screen.getByRole('list', { name: t('versionsWithEntry') });
    fireEvent.click(within(track).getByRole('button', { name: t('openVersionEntry', { name: '万璇玑', version: VERSION_LABELS[middleWithEntry] }) }));
    expect(onVersionChange.mock.calls).toEqual([[latestWithEntry], [firstWithEntry], [middleWithEntry]]);
    expect(within(track).queryByRole('button', { name: t('openVersionEntry', { name: '万璇玑', version: VERSION_LABELS[oldestVersion] }) })).toBeNull();
  });

  it('names the character by the aliases of the versions that have it, and titles the open version', () => {
    render(
      <MissingCharacterState
        name="万璇玑"
        version={oldestVersion}
        availableVersions={availableVersions}
        aliases={['万宝楼大小姐', '内务堂主']}
        onVersionChange={vi.fn()}
      />,
    );

    expect(screen.getByText(['万宝楼大小姐', '内务堂主'].join(t('aliasSeparator')))).toBeInTheDocument();
    const track = screen.getByRole('list', { name: t('versionsWithEntry') });
    expect(within(track).getByTitle(`${VERSION_LABELS[oldestVersion]} · ${t('notIncluded')}`)).toHaveAttribute('aria-current', 'true');
  });

  it('offers no versions when none has the entry', () => {
    render(<MissingCharacterState name="万璇玑" version={oldestVersion} availableVersions={[]} onVersionChange={vi.fn()} />);
    expect(screen.queryByRole('list')).toBeNull();
    for (const version of Object.values(VERSION_LABELS)) {
      expect(screen.queryByRole('button', { name: t('viewVersionLore', { version }) })).toBeNull();
      expect(screen.queryByRole('button', { name: t('startFromVersion', { version }) })).toBeNull();
    }
  });
});
