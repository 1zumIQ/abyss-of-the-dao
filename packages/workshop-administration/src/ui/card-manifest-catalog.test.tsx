/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CardManifestAdministrationView } from '@daoyuan/workshop-administration/domain';

import { CardManifestCatalog, CardManifestVersionPicker } from './card-manifest-catalog';
import { messages } from './card-manifest-messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));

const manifestHash = `sha256:3f9a1c${'0'.repeat(54)}e07b`;
const sourceHash = `sha256:b41d07${'1'.repeat(54)}92c5`;
const entryHash = `sha256:${'c'.repeat(64)}`;

function summary(coreVersion: string, entryGroupCount: number, entryCount: number) {
  return {
    coreVersion,
    cardManifestHash: manifestHash,
    publishedSchemaVersion: 1 as const,
    source: {
      catalogVersion: 'v55',
      formalName: '道渊',
      aliases: [],
      contentHash: sourceHash,
    },
    entryGroupCount,
    entryCount,
  };
}

const view: CardManifestAdministrationView = {
  schemaVersion: 2,
  items: [summary('5.5.0', 2, 3), summary('5.4.0', 1, 1)],
  selected: {
    ...summary('5.5.0', 2, 3),
    validation: 'loader-and-codec-valid',
    coreId: 'daoyuan.core',
    entries: [{
      entryId: 'daoyuan.characters.yaoxi',
      kind: 'character',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'worldbook',
        sourceId: 7,
        sourceName: '瑶汐',
        contentHash: entryHash,
      },
    }, {
      entryId: 'daoyuan.worldbook.azure',
      kind: 'worldbook',
      defaultEnabled: false,
      sourceBinding: {
        sourceType: 'worldbook',
        sourceId: 9,
        sourceName: '青云宗',
        contentHash: entryHash,
      },
    }, {
      entryId: 'daoyuan.script.azure',
      kind: 'script',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'script',
        sourceId: 'a6165a82-343c-478f-8307-b89717b05373',
        sourceName: '青云宗脚本',
        contentHash: entryHash,
      },
    }],
    entryGroups: [{
      id: 'daoyuan.realm.characters',
      displayName: 'Core characters',
      description: 'The core cast',
      memberCounts: [{ kind: 'character', count: 1 }],
      members: [{ entryId: 'daoyuan.characters.yaoxi', kind: 'character', defaultEnabled: true }],
    }, {
      id: 'daoyuan.realm.sects',
      displayName: 'Sect system',
      description: '',
      memberCounts: [{ kind: 'worldbook', count: 1 }, { kind: 'script', count: 1 }],
      members: [
        { entryId: 'daoyuan.worldbook.azure', kind: 'worldbook', defaultEnabled: false },
        // An entry may belong to several groups.
        { entryId: 'daoyuan.characters.yaoxi', kind: 'character', defaultEnabled: true },
        { entryId: 'daoyuan.script.azure', kind: 'script', defaultEnabled: true },
      ],
    }],
  },
};

beforeEach(() => router.replace.mockClear());

const picker = () => screen.getByRole('combobox', { name: t('cardmanifestcatalog.coreVersion') });

describe('CardManifestVersionPicker', () => {
  it('offers every core version with its group and entry counts', () => {
    render(<CardManifestVersionPicker view={view} />);

    expect(picker()).toHaveValue('5.5.0');
    // The singular and plural counts are the behaviour here.
    expect(within(picker()).getAllByRole('option').map((option) => option.textContent)).toEqual([
      t('cardmanifestcatalog.versionOption', {
        version: '5.5.0',
        groups: t('cardmanifestcatalog.groupsMany', { count: 2 }),
        entries: t('cardmanifestcatalog.entriesMany', { count: 3 }),
      }),
      t('cardmanifestcatalog.versionOption', {
        version: '5.4.0',
        groups: t('cardmanifestcatalog.groupsOne'),
        entries: t('cardmanifestcatalog.entriesOne'),
      }),
    ]);
  });

  it('replaces the history entry when a version is picked', () => {
    render(<CardManifestVersionPicker view={view} />);

    fireEvent.change(picker(), { target: { value: '5.4.0' } });

    expect(router.replace).toHaveBeenCalledWith(
      '/workshop/admin/card-manifests?coreVersion=5.4.0',
      { scroll: false },
    );
  });
});

describe('CardManifestCatalog', () => {
  const membersOf = (name: string) => t('cardmanifestcatalog.membersOf', { name });
  const groupsRegion = () => screen.getByRole('region', { name: t('cardmanifestcatalog.entryGroups') });
  const entriesRegion = () => screen.getByRole('region', { name: t('cardmanifestcatalog.builtinEntries') });
  const groupToggle = (name: string, expanded: boolean) => within(groupsRegion()).getByRole('button', {
    name: t(expanded ? 'cardmanifestcatalog.collapseGroup' : 'cardmanifestcatalog.expandGroup', { name }),
  });

  it('shows the selected core with its facts and copyable checksums', () => {
    render(<CardManifestCatalog view={view} />);

    expect(screen.getByRole('heading', {
      name: t('cardmanifestcatalog.selectedTitle', { name: '道渊', version: '5.5.0' }),
    })).toBeVisible();
    expect(screen.getByTitle(manifestHash)).toBeVisible();
    expect(screen.getByTitle(sourceHash)).toBeVisible();
    expect(screen.getByRole('button', { name: t('cardmanifestcatalog.copyManifestChecksum') })).toBeVisible();
    expect(screen.getByRole('button', { name: t('cardmanifestcatalog.copySourceContentChecksum') })).toBeVisible();
  });

  it('counts a group\'s members by kind', () => {
    render(<CardManifestCatalog view={view} />);

    const row = within(groupsRegion()).getAllByRole('row')
      .find((candidate) => within(candidate).queryByRole('button', {
        name: t('cardmanifestcatalog.expandGroup', { name: 'Sect system' }),
      }));
    const [, , members, byKind] = within(row!).getAllByRole('cell');
    expect(members).toHaveTextContent('3');
    expect(byKind).toHaveTextContent([
      t('cardmanifestcatalog.kindCount', { kind: t('cardmanifestcatalog.kind.worldbook'), count: 1 }),
      t('cardmanifestcatalog.kindCount', { kind: t('cardmanifestcatalog.kind.script'), count: 1 }),
    ].join(' · '));
  });

  it('keeps every group closed until it is opened', () => {
    render(<CardManifestCatalog view={view} />);

    expect(groupToggle('Core characters', false)).toHaveAttribute('aria-expanded', 'false');
    expect(groupToggle('Sect system', false)).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list', { name: membersOf('Core characters') })).toBeNull();
    expect(screen.queryByRole('list', { name: membersOf('Sect system') })).toBeNull();
  });

  it('opens a group to its members and their default switches', () => {
    render(<CardManifestCatalog view={view} />);

    fireEvent.click(groupToggle('Sect system', false));

    expect(groupToggle('Sect system', true)).toHaveAttribute('aria-expanded', 'true');
    const members = within(screen.getByRole('list', { name: membersOf('Sect system') })).getAllByRole('listitem');
    expect(members).toHaveLength(3);
    expect(members[0]).toHaveTextContent('青云宗');
    expect(members[0]).toHaveTextContent(t('cardmanifestcatalog.disabledByDefault'));
    expect(members[1]).toHaveTextContent('瑶汐');
    expect(members[1]).toHaveTextContent(t('cardmanifestcatalog.enabledByDefault'));
  });

  it('closes an open group', () => {
    render(<CardManifestCatalog view={view} />);

    fireEvent.click(groupToggle('Core characters', false));
    fireEvent.click(groupToggle('Core characters', true));

    expect(screen.queryByRole('list', { name: membersOf('Core characters') })).toBeNull();
  });

  it('lists every built-in entry the core owns with its kind, default and source', () => {
    render(<CardManifestCatalog view={view} />);

    expect(within(entriesRegion()).getByText(t('cardmanifestcatalog.ownedByCore', { id: 'daoyuan.core' })))
      .toBeVisible();
    // Manifest order.
    const [, ...rows] = within(entriesRegion()).getAllByRole('row');
    expect(rows).toHaveLength(3);
    ['daoyuan.characters.yaoxi', 'daoyuan.worldbook.azure', 'daoyuan.script.azure'].forEach((entryId, index) => {
      expect(within(rows[index]!).getByText(entryId)).toBeInTheDocument();
    });
    const [name, kind, defaultSwitch, source] = within(rows[1]!).getAllByRole('cell');
    expect(within(name!).getByText('青云宗')).toBeInTheDocument();
    expect(kind).toHaveTextContent(t('cardmanifestcatalog.kind.worldbook'));
    expect(defaultSwitch).toHaveTextContent(t('cardmanifestcatalog.disabledByDefault'));
    expect(source).toHaveTextContent(t('cardmanifestcatalog.source', { value1: '9' }));
  });

  it('says when a core has no Entry Groups', () => {
    render(<CardManifestCatalog view={{
      ...view,
      selected: { ...view.selected, entryGroupCount: 0, entryGroups: [] },
    }}
    />);

    expect(within(groupsRegion()).getByText(t('cardmanifestcatalog.noEntryGroups'))).toBeVisible();
    expect(within(groupsRegion()).queryByRole('table')).toBeNull();
  });
});
