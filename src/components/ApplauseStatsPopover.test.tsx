import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApplauseStore, type ApplauseClientEnvironment } from '../applause/client-store';
import { getBeijingPeriods } from '../applause/periods';
import { ACTIVE_APPLAUSE_CHARACTERS } from '../applause/registry';
import { ApplauseButton } from './ApplauseButton';
import { ApplauseProvider } from './ApplauseProvider';
import { ApplauseStatsPopover } from './ApplauseStatsPopover';

describe('ApplauseStatsPopover', () => {
  it('loads five confirmed values and consumes Escape before the parent surface', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const timestamp = '2026-07-10T12:00:00.000Z';
    const parentEscape = jest.fn();
    const env: ApplauseClientEnvironment = {
      fetch: jest.fn(async () => new Response(JSON.stringify({
        schemaVersion: 1,
        asOf: timestamp,
        timezone: 'Asia/Shanghai',
        periods: getBeijingPeriods(new Date(timestamp)),
        counts: { day: 12, week: 80, month: 320, year: 2400, total: 5600 },
        characterId: character.characterId,
        name: character.name,
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch,
      wallNow: () => Date.parse(timestamp),
      monoNow: () => 0,
      setTimeout: () => 1 as unknown as ReturnType<typeof setTimeout>,
      clearTimeout: () => undefined,
    };
    const store = new ApplauseStore(env);
    render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <div onKeyDown={parentEscape}>
          <ApplauseStatsPopover character={{ id: character.characterId, name: character.name }} />
        </div>
      </ApplauseProvider>,
    );

    const trigger = screen.getByRole('button', { name: `查看 ${character.name} 的热度统计` });
    expect(trigger).toHaveClass('c-icon-button');
    expect(trigger).not.toHaveTextContent('热度统计');
    expect(trigger.querySelector('svg')).toBeInTheDocument();
    fireEvent.click(trigger);
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: `${character.name} 热度统计` })).toBeInTheDocument();
    });
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('80')).toBeInTheDocument();
    expect(screen.getByText('320')).toBeInTheDocument();
    expect(screen.getByText('2,400')).toBeInTheDocument();
    expect(screen.getByText('5,600')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: `${character.name} 热度统计` })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(parentEscape).not.toHaveBeenCalled();
  });

  it('switches between confirmed stats and transient like feedback without swallowing the like', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const timestamp = '2026-07-10T12:00:00.000Z';
    const env: ApplauseClientEnvironment = {
      fetch: jest.fn(async () => new Response(JSON.stringify({
        schemaVersion: 1,
        asOf: timestamp,
        timezone: 'Asia/Shanghai',
        periods: getBeijingPeriods(new Date(timestamp)),
        counts: { day: 12, week: 80, month: 320, year: 2400, total: 5600 },
        characterId: character.characterId,
        name: character.name,
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch,
      wallNow: () => Date.parse(timestamp),
      monoNow: () => 0,
      setTimeout: () => 1 as unknown as ReturnType<typeof setTimeout>,
      clearTimeout: () => undefined,
    };
    render(
      <ApplauseProvider store={new ApplauseStore(env)} enableLifecycle={false}>
        <ApplauseButton character={{ id: character.characterId, name: character.name }} />
        <ApplauseStatsPopover character={{ id: character.characterId, name: character.name }} />
      </ApplauseProvider>,
    );
    const likeButton = screen.getByRole('button', { name: `为 ${character.name} 点赞` });
    const statsButton = screen.getByRole('button', { name: `查看 ${character.name} 的热度统计` });

    fireEvent.click(statsButton);
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: `${character.name} 热度统计` })).toBeInTheDocument();
    });
    fireEvent.click(likeButton);

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: `${character.name} 热度统计` })).not.toBeInTheDocument();
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).toBeInTheDocument();
    });
    expect(document.querySelector('[data-applause-count-popover-open="true"]')).toHaveAttribute('data-current-value', '5,601');

    fireEvent.click(statsButton);
    await waitFor(() => {
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).not.toBeInTheDocument();
      expect(document.querySelector('.c-applause-count-popover')).not.toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: `${character.name} 热度统计` })).toBeInTheDocument();
    });
  });
});
