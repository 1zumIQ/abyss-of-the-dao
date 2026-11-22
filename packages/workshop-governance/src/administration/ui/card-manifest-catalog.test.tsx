/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CardManifestAdministrationViewV1 } from '@daoyuan/workshop-governance/administration/domain';

import { CardManifestCatalog, CardManifestVersionPicker } from './card-manifest-catalog';
import { messages } from './card-manifest-messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));

const manifestHash = `sha256:3f9a1c${'0'.repeat(54)}e07b`;
const sourceHash = `sha256:b41d07${'1'.repeat(54)}92c5`;
const entryHash = `sha256:${'c'.repeat(64)}`;

function summary(coreVersion: string, componentCount: number, entryCount: number) {
  return {
    coreVersion,
    cardManifestHash: manifestHash,
    source: {
      catalogVersion: 'v55',
      formalName: '道渊',
      aliases: [],
      contentHash: sourceHash,
    },
    componentCount,
    entryCount,
  };
}

const view: CardManifestAdministrationViewV1 = {
  schemaVersion: 1,
  items: [summary('5.5.0', 2, 2), summary('5.4.0', 1, 1)],
  selected: {
    ...summary('5.5.0', 2, 2),
    validation: 'loader-and-codec-valid',
    components: [{
      id: 'daoyuan.core.characters',
      displayName: 'Core characters',
      description: 'The core cast',
      required: true,
      dependencies: [],
      conflicts: [],
      entries: [{
        entryId: 'daoyuan.characters.yaoxi',
        kind: 'worldbook',
        provenance: 'source-backed',
        defaultEnabled: true,
        sourceBinding: {
          sourceType: 'worldbook',
          sourceId: 7,
          sourceName: '瑶汐',
          contentHash: entryHash,
        },
      }],
    }, {
      id: 'daoyuan.core.sects',
      displayName: 'Sect system',
      description: '',
      required: false,
      dependencies: [{ targetId: 'daoyuan.core.characters', range: '^5.5' }],
      conflicts: [],
      entries: [{
        entryId: 'daoyuan.sects.azure',
        kind: 'worldbook',
        provenance: 'source-backed',
        defaultEnabled: false,
        sourceBinding: {
          sourceType: 'worldbook',
          sourceId: 9,
          sourceName: '青云宗',
          contentHash: entryHash,
        },
      }],
    }],
  },
};

beforeEach(() => router.replace.mockClear());

const picker = () => screen.getByRole('combobox', { name: t('cardmanifestcatalog.coreVersion') });

describe('CardManifestVersionPicker', () => {
  it('offers every core version with its component and entry counts', () => {
    render(<CardManifestVersionPicker view={view} />);

    expect(picker()).toHaveValue('5.5.0');
    // The singular and plural counts are the behaviour here.
    expect(within(picker()).getAllByRole('option').map((option) => option.textContent)).toEqual([
      t('cardmanifestcatalog.versionOption', {
        version: '5.5.0',
        components: t('cardmanifestcatalog.componentsMany', { count: 2 }),
        entries: t('cardmanifestcatalog.entriesMany', { count: 2 }),
      }),
      t('cardmanifestcatalog.versionOption', {
        version: '5.4.0',
        components: t('cardmanifestcatalog.componentsOne'),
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
  const entriesOf = (name: string) => t('cardmanifestcatalog.entriesOf', { name });
  const componentRows = () => {
    // Each component row is followed by its hidden-or-open detail row.
    const [, core, , sects] = within(screen.getByRole('table')).getAllByRole('row', { hidden: true });
    return { core: core!, sects: sects! };
  };

  it('shows the selected manifest with its facts and copyable checksums', () => {
    render(<CardManifestCatalog view={view} />);

    expect(screen.getByRole('heading', {
      name: t('cardmanifestcatalog.selectedTitle', { name: '道渊', version: '5.5.0' }),
    })).toBeVisible();
    expect(screen.getByTitle(manifestHash)).toBeVisible();
    expect(screen.getByTitle(sourceHash)).toBeVisible();
    expect(screen.getByRole('button', { name: t('cardmanifestcatalog.copyManifestChecksum') })).toBeVisible();
    expect(screen.getByRole('button', { name: t('cardmanifestcatalog.copySourceContentChecksum') })).toBeVisible();
  });

  it('names whether a component is required and what it depends on', () => {
    render(<CardManifestCatalog view={view} />);

    const [, , requirement, , dependsOn] = within(componentRows().sects).getAllByRole('cell');
    expect(requirement).toHaveTextContent(t('cardmanifestcatalog.optional'));
    expect(dependsOn).toHaveTextContent('daoyuan.core.characters ^5.5');
  });

  it('opens the first component to its entries and keeps the others closed', () => {
    render(<CardManifestCatalog view={view} />);

    const { core, sects } = componentRows();
    expect(within(core).getByRole('button', { name: t('cardmanifestcatalog.collapseComponent', { name: 'Core characters' }) }))
      .toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('list', { name: entriesOf('Core characters') })).toHaveTextContent('瑶汐');
    expect(within(sects).getByRole('button', { name: t('cardmanifestcatalog.expandComponent', { name: 'Sect system' }) }))
      .toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list', { name: entriesOf('Sect system') })).toBeNull();
  });

  it('opens a closed component to its entries', () => {
    render(<CardManifestCatalog view={view} />);

    const toggle = within(componentRows().sects)
      .getByRole('button', { name: t('cardmanifestcatalog.expandComponent', { name: 'Sect system' }) });
    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(within(screen.getByRole('list', { name: entriesOf('Sect system') }))
      .getByText(t('cardmanifestcatalog.disabledByDefault'))).toBeInTheDocument();
  });

  it('closes an open component', () => {
    render(<CardManifestCatalog view={view} />);

    fireEvent.click(within(componentRows().core)
      .getByRole('button', { name: t('cardmanifestcatalog.collapseComponent', { name: 'Core characters' }) }));

    expect(screen.queryByRole('list', { name: entriesOf('Core characters') })).toBeNull();
  });
});
