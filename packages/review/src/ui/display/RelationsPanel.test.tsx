/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { messages } from './messages';
import { RelationsPanel } from './RelationsPanel';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);

const panel = () => screen.getByRole('region', { name: t('relationspanel.dependenciesAndConflicts') });
/** The version range listed under a relation target's term within a group. */
function rangeOf(container: HTMLElement, targetId: string): HTMLElement | undefined {
  const index = within(container).getAllByRole('term').findIndex((term) => term.textContent === targetId);
  return index === -1 ? undefined : within(container).getAllByRole('definition')[index];
}

describe('RelationsPanel', () => {
  it('lists each dependency and conflict with its version range', () => {
    render(<RelationsPanel relations={{
      dependencies: [{ relation: 'dependency', targetId: 'dlc:core.combat', range: '^1.0.0' }],
      conflicts: [{ relation: 'conflict', targetId: 'mod:legacy.snow', range: '*' }],
    }} />);

    expect(rangeOf(panel(), 'dlc:core.combat')).toHaveTextContent('^1.0.0');
    expect(rangeOf(panel(), 'mod:legacy.snow')).toHaveTextContent('*');
  });

  it('says none under both headings when both lists are empty', () => {
    render(<RelationsPanel relations={{ dependencies: [], conflicts: [] }} />);

    expect(within(panel()).getByRole('heading', { level: 3, name: t('relationspanel.dependency') })).toBeVisible();
    expect(within(panel()).getByRole('heading', { level: 3, name: t('relationspanel.conflict') })).toBeVisible();
    expect(within(panel()).getAllByText(t('relationspanel.none'))).toHaveLength(2);
  });

  it('keeps a frozen relation on a former card component as recorded and marks it', () => {
    render(<RelationsPanel relations={{
      dependencies: [
        { relation: 'dependency', targetId: 'daoyuan.core', range: '^5.2.0' },
        { relation: 'dependency', targetId: 'daoyuan.regex.workshop_character_injection', range: '^5.2.0' },
      ],
      conflicts: [],
    }} />);

    const terms = within(panel()).getAllByRole('term');
    expect(terms[1]).toHaveTextContent('daoyuan.regex.workshop_character_injection');
    expect(within(terms[1]!).getByText(t('relationspanel.historicalCardComponent'))).toBeInTheDocument();
    expect(within(terms[0]!).queryByText(t('relationspanel.historicalCardComponent'))).not.toBeInTheDocument();
    expect(within(panel()).getAllByRole('definition')[1]).toHaveTextContent('^5.2.0');
  });

  it('renders nothing without relations', () => {
    const { container } = render(<RelationsPanel />);

    expect(container).toBeEmptyDOMElement();
  });
});
