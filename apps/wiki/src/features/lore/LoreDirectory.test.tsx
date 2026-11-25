import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import { LoreMobileControls } from "./LoreDirectory";
import { builtinLoreSource } from "./lore-source";

const replace = vi.hoisted(() => vi.fn());
const pathname = vi.hoisted(() => vi.fn(
  () => '/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB',
));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  usePathname: () => pathname(),
  useRouter: () => ({ replace }),
}); });

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

describe('LoreMobileControls', () => {
  it('resets search and category through the shared menu action', async () => {
    const onQueryChange = vi.fn();
    render(
      <MobileShell tabs={[]} title="设定集" linkComponent={TestLink}>
        <LoreMobileControls
          source={builtinLoreSource('v52')}
          currentRoute={{ category: '境界体系' }}
          query="境界"
          onQueryChange={onQueryChange}
          filteredGroups={[{
            category: '境界体系',
            count: 1,
            entries: [{
              id: 1,
              category: '境界体系',
              title: '修炼境界',
              keys: [],
            }],
          }]}
        />
      </MobileShell>,
    );

    fireEvent.pointerDown(
      screen.getByRole('button', { name: "Open filters and settings" }),
      { button: 0, ctrlKey: false },
    );
    const filterActions = await screen.findByRole('group', { name: "Filter actions" });
    fireEvent.click(within(filterActions).getByRole('menuitem', { name: "Reset filters" }));

    expect(onQueryChange).toHaveBeenCalledWith('');
    expect(replace).toHaveBeenCalledWith('/v52/lore');
  });
});
