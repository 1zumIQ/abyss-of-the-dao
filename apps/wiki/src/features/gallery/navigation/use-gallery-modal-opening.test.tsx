import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { RouteModalCoordinatorStateProvider, useRouteModalOpeningState } from '@/features/modal/navigation/RouteModalCoordinator';
import { DEFAULT_PORTRAIT_PREFERENCES, type PortraitPreferences } from '@/features/preferences/preferences';
import type { BuiltinGalleryCharacter, GalleryCharacter } from '@/features/gallery/gallery';
import { useGalleryModalOpening } from "./use-gallery-modal-opening";

const router = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  prefetch: vi.fn(),
}));

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({ usePathname: () => '/v51', useRouter: () => router });
});

const SOURCE = { kind: 'builtin', version: 'v51' } as const;
const portrait = { url: '/portraits/x.webp', width: 720, height: 1080 };

function makeCharacter(id: number, name: string, extra: Partial<BuiltinGalleryCharacter> = {}): BuiltinGalleryCharacter {
  return {
    id,
    entryId: `wiki:${id}`,
    name,
    aliases: [],
    affiliation: '玉灵宫',
    affiliations: ['玉灵宫'],
    gender: '男',
    world: '玄天界',
    realm: '筑基初期',
    realmTier: '筑基期',
    cardSummary: '测试身份',
    portrait,
    ...extra,
  };
}

const characters = [
  makeCharacter(1, '测试角色一', { femalePortrait: { ...portrait, url: '/portraits/x-female.webp' } }),
  makeCharacter(2, '测试角色二'),
];

/** Every identity `selectCharacter` was handed, one per render. */
let identities: ((character: GalleryCharacter) => void)[] = [];

function Probe({
  filteredCharacters,
  portraitPreferences,
}: {
  filteredCharacters: GalleryCharacter[];
  portraitPreferences: PortraitPreferences;
}) {
  const { selectCharacter } = useGalleryModalOpening({
    source: SOURCE,
    filteredCharacters,
    portraitPreferences,
    galleryBackgroundSearch: '',
  });
  identities.push(selectCharacter);
  const opening = useRouteModalOpeningState();

  return (
    <>
      <button type="button" onClick={() => selectCharacter(filteredCharacters[0])}>
        打开第一位
      </button>
      <output aria-label="Opening portrait">{opening?.image?.portrait.url}</output>
    </>
  );
}

function Harness(props: {
  filteredCharacters: GalleryCharacter[];
  portraitPreferences?: PortraitPreferences;
}) {
  return (
    <ModalInteractionProvider initialState={{ variant: 'gallery' }}>
      <RouteModalCoordinatorStateProvider>
        <Probe
          filteredCharacters={props.filteredCharacters}
          portraitPreferences={props.portraitPreferences ?? DEFAULT_PORTRAIT_PREFERENCES}
        />
      </RouteModalCoordinatorStateProvider>
    </ModalInteractionProvider>
  );
}

describe('useGalleryModalOpening', () => {
  beforeEach(() => {
    identities = [];
    router.push.mockClear();
  });

  it('keeps the open callback stable while the gallery list changes', async () => {
    const view = render(<Harness filteredCharacters={characters} />);

    // Reordering the array preserves callback identity so memoized cards avoid
    // rerendering the entire mounted grid for one reorder.
    view.rerender(<Harness filteredCharacters={[...characters]} />);
    view.rerender(<Harness filteredCharacters={[...characters].reverse()} />);
    view.rerender(<Harness filteredCharacters={characters.slice(0, 1)} />);

    expect(new Set(identities).size).toBe(1);
  });

  it('opens with the portrait preference the reader last chose', async () => {
    const user = userEvent.setup();
    const view = render(<Harness filteredCharacters={characters} />);

    view.rerender(
      <Harness
        filteredCharacters={characters}
        portraitPreferences={{ female: true, special: false }}
      />,
    );
    await user.click(screen.getByRole('button', { name: '打开第一位' }));

    // A stable callback still reads the latest committed preferences.
    await waitFor(() => expect(router.push).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('Opening portrait')).toHaveTextContent('/portraits/x-female.webp');
  });
});
