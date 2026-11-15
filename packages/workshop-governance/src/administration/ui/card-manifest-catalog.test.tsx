/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CardManifestAdministrationViewV1 } from '@daoyuan/workshop-governance/administration/domain';

import { CardManifestCatalog, CardManifestVersionPicker } from './card-manifest-catalog';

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

describe('CardManifestVersionPicker', () => {
  it('offers every core version and replaces the history entry when one is picked', () => {
    render(<CardManifestVersionPicker view={view} />);

    const picker = screen.getByRole('combobox', { name: 'Core version' });
    expect(picker).toHaveValue('5.5.0');
    expect(within(picker).getAllByRole('option').map((option) => option.textContent)).toEqual([
      '5.5.0 · 2 components · 2 entries',
      '5.4.0 · 1 component · 1 entry',
    ]);
    fireEvent.change(picker, { target: { value: '5.4.0' } });
    expect(router.replace).toHaveBeenCalledWith(
      '/workshop/admin/card-manifests?coreVersion=5.4.0',
      { scroll: false },
    );
  });
});

describe('CardManifestCatalog', () => {
  it('shows the selected manifest with its facts and copyable checksums', () => {
    render(<CardManifestCatalog view={view} />);

    expect(screen.getByRole('heading', { name: '道渊 · core 5.5.0' })).toBeVisible();
    expect(screen.getByTitle(manifestHash)).toBeVisible();
    expect(screen.getByTitle(sourceHash)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Copy manifest checksum' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Copy source content checksum' })).toBeVisible();
  });

  it('lists components in one table whose rows open to their entries', () => {
    render(<CardManifestCatalog view={view} />);

    const table = screen.getByRole('table');
    const [, core, , sects] = within(table).getAllByRole('row');
    expect(sects).toHaveTextContent('Optional');
    expect(sects).toHaveTextContent('daoyuan.core.characters ^5.5');
    const coreToggle = within(core!).getByRole('button', { name: 'Collapse Core characters' });
    expect(coreToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('list', { name: 'Entries of Core characters' })).toHaveTextContent('瑶汐');

    const sectsToggle = within(sects!).getByRole('button', { name: 'Expand Sect system' });
    expect(screen.queryByRole('list', { name: 'Entries of Sect system' })).toBeNull();
    fireEvent.click(sectsToggle);
    expect(sectsToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('list', { name: 'Entries of Sect system' }))
      .toHaveTextContent('Disabled by default');

    fireEvent.click(coreToggle);
    expect(screen.queryByRole('list', { name: 'Entries of Core characters' })).toBeNull();
  });
});
