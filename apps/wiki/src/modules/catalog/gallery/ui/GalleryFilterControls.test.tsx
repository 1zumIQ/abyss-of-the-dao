import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import {
  AFFILIATIONS,
  GENDERS,
  REALM_TIERS,
  WORLDS,
} from '@daoyuan/catalog/character/domain';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@daoyuan/ui/drawer';

import {
  GalleryFilterControls,
  GalleryFilterSheetFooter,
} from './FilterPanel';

describe('GalleryFilterControls', () => {
  it('places completion beside reset and closes the mobile filter sheet', async () => {
    const user = userEvent.setup();
    render(
      <Drawer defaultOpen>
        <DrawerContent showCloseButton={false} aria-label="人物筛选">
          <DrawerTitle>人物筛选</DrawerTitle>
          <DrawerDescription>当前显示 全部 位人物</DrawerDescription>
          <div className="c-filter-sheet__body c-scroll-region">
            <GalleryFilterControls
              genders={new Set(GENDERS)}
              onGendersChange={vi.fn()}
              worlds={new Set(WORLDS)}
              onWorldsChange={vi.fn()}
              realms={new Set(REALM_TIERS)}
              onRealmsChange={vi.fn()}
              affiliations={new Set(AFFILIATIONS)}
              onAffiliationsChange={vi.fn()}
            />
          </div>
          <GalleryFilterSheetFooter canReset={false} onReset={vi.fn()} />
        </DrawerContent>
      </Drawer>,
    );

    expect(screen.getByRole('dialog', { name: "人物筛选" })).toBeInTheDocument();
    const footer = screen.getByRole('button', { name: "Done" }).parentElement;
    expect(footer).toContainElement(screen.getByRole('button', { name: "Reset conditions" }));
    expect(screen.queryByRole('button', { name: "Back to top" })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: "Done" }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: "人物筛选" })).not.toBeInTheDocument();
    });
  });
});
