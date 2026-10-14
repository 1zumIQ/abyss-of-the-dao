/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { RelationsPanel } from './RelationsPanel';

describe('RelationsPanel', () => {
  it('renders dependencies and conflicts with targetId and range', () => {
    const relations = {
      dependencies: [
        { relation: 'dependency' as const, targetId: 'dlc:core.combat', range: '^1.0.0' },
      ],
      conflicts: [
        { relation: 'conflict' as const, targetId: 'mod:legacy.snow', range: '*' },
      ],
    };

    render(<RelationsPanel relations={relations} />);

    expect(screen.getByRole('heading', { name: "Dependencies and conflicts" })).toBeInTheDocument();
    expect(screen.getByText(/1 dependencies\s*·\s*1 conflicts/u)).toBeInTheDocument();
    expect(screen.getByText('dlc:core.combat')).toBeInTheDocument();
    expect(screen.getByText('^1.0.0')).toBeInTheDocument();
    expect(screen.getByText('mod:legacy.snow')).toBeInTheDocument();
    expect(screen.getByText('*')).toBeInTheDocument();
  });

  it("renders none when a relation list is empty", () => {
    const relations = {
      dependencies: [],
      conflicts: [],
    };

    render(<RelationsPanel relations={relations} />);
    const noRelations = screen.getAllByText("None");
    expect(noRelations.length).toBe(2);
  });

  it('renders nothing when relations is undefined', () => {
    const { container } = render(<RelationsPanel />);
    expect(container.firstChild).toBeNull();
  });
});
