/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { tavernMigrationMessages } from './messages';
import { useTavernMigrationSettingsSection } from './useTavernMigrationSettingsSection';

const t = (key: keyof typeof tavernMigrationMessages.en) => translate(tavernMigrationMessages, 'en', key);

const content = vi.hoisted(() => ({ loaded: vi.fn() }));

vi.mock('./TavernMigrationSection', () => {
  content.loaded();
  return { TavernMigrationSettingsContent: () => <p>Migration content</p> };
});

const originalParent = Object.getOwnPropertyDescriptor(window, 'parent');

function Probe() {
  const section = useTavernMigrationSettingsSection(false);
  return section === null ? <p>No section</p> : (
    <section aria-label={String(section.label)}>
      <h2>{section.title}</h2>
      {section.content}
    </section>
  );
}

afterEach(() => {
  if (originalParent) Object.defineProperty(window, 'parent', originalParent);
});

describe('Settings › Migration section hook', () => {
  it('offers no section, and loads no content, outside a Tavern embed', () => {
    render(<Probe />);
    expect(screen.getByText('No section')).toBeInTheDocument();
    expect(content.loaded).not.toHaveBeenCalled();
  });

  it('offers a lazily loaded Migration section inside a Tavern embed', async () => {
    Object.defineProperty(window, 'parent', { configurable: true, value: {} });
    render(<Probe />);
    expect(screen.getByRole('region', { name: t('label') })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: t('title') })).toBeInTheDocument();
    expect(await screen.findByText('Migration content')).toBeInTheDocument();
    expect(content.loaded).toHaveBeenCalledOnce();
  });
});
