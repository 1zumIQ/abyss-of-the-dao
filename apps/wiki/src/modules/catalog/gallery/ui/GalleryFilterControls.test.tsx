import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import {
  AFFILIATIONS,
  GENDERS,
  REALM_TIERS,
  WORLDS,
} from '@daoyuan/catalog/character/domain';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@daoyuan/ui/sheet';

import {
  GalleryFilterControls,
  GalleryFilterSheetFooter,
} from './FilterPanel';

describe('GalleryFilterControls', () => {
  it('places completion beside reset and closes the mobile filter sheet', async () => {
    const user = userEvent.setup();
    render(
      <Sheet defaultOpen>
        <SheetContent showCloseButton={false} aria-label="人物筛选">
          <SheetTitle>人物筛选</SheetTitle>
          <SheetDescription>当前显示 全部 位人物</SheetDescription>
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
        </SheetContent>
      </Sheet>,
    );

    const footer = screen.getByRole('button', { name: "Done" }).parentElement;
    expect(footer).toContainElement(screen.getByRole('button', { name: "Reset conditions" }));
    expect(screen.queryByRole('button', { name: "Back to top" })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: "Done" }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: "Character filters" })).not.toBeInTheDocument();
    });
  });
});
