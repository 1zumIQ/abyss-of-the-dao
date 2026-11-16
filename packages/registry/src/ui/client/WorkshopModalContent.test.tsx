/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import { postEmbedClose } from '@daoyuan/modal/embed/ui/modal-bridge';

import {
  createWorkshopModalTestDocument,
  workshopModalTestIds,
} from '@daoyuan/registry/testing/modal-asset-fixture';

import { WorkshopModalContent } from './WorkshopModalContent';

beforeAll(async () => {
  // Compile the real Markdown renderer before DOM wait timers start.
  await import('@daoyuan/registry/ui/SafeMarkdown');
});

vi.mock('@daoyuan/modal/embed/ui/modal-bridge', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/modal/embed/ui/modal-bridge')>(),
  postEmbedClose: vi.fn(),
}));

function themedImage(theme: string, comment: string) {
  return {
    url: `https://assets.example/${theme}.webp`,
    theme,
    tags: [],
    comment,
  };
}

const themedImages = [
  themedImage('default', '默认立绘'),
  themedImage('nai', 'NAI 立绘'),
  themedImage('wedding', '婚服立绘'),
  themedImage('female', '女版立绘'),
  themedImage('special', '特殊立绘'),
] satisfies ReturnType<typeof createWorkshopModalTestDocument>['images'];

const originalMatchMedia = window.matchMedia;

function useMobileViewport() {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === '(max-width: 45rem)',
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function asset(
  entryType: 'character' | 'worldbook',
  images?: ReturnType<typeof createWorkshopModalTestDocument>['images'],
) {
  const document = createWorkshopModalTestDocument();
  return workshopModalAssetCodecV4.encode({
    type: 'workshop',
    packageId: workshopModalTestIds.packageId,
    version: workshopModalTestIds.version,
    entryId: workshopModalTestIds.entryId,
    entryType,
    document: { ...document, images: images ?? document.images },
  });
}

describe('WorkshopModalContent', () => {
  beforeEach(() => {
    vi.mocked(postEmbedClose).mockClear();
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('renders the Workshop projection with shared media and no Wiki actions', async () => {
    render(
      <WorkshopModalContent
        asset={asset('character')}
        detailHref="/workshop/packages/dlc%3Adaoyuan.cloud_guest/releases/1.2.0"
      />,
    );

    expect(screen.getByRole('dialog', { name: '云海访客' })).toBeInTheDocument();
    expect(screen.getByText("Character")).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: '来自 Workshop 的正文' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '云海立绘' })).toHaveAttribute(
      'src',
      workshopModalTestIds.imageUrl,
    );

    fireEvent.click(screen.getByRole('button', { name: 'portrait 2' }));
    expect(screen.getByRole('img', { name: '夜景' })).toHaveAttribute(
      'src',
      workshopModalTestIds.alternateImageUrl,
    );
    expect(screen.queryByRole('button', { name: "Previous image" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Next image" })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();

    const detailLink = screen.getByRole('link', { name: /View in Workshop/ });
    expect(detailLink).toHaveAttribute(
      'href',
      '/workshop/packages/dlc%3Adaoyuan.cloud_guest/releases/1.2.0',
    );
    expect(detailLink).toHaveAttribute('target', '_blank');
    expect(detailLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(detailLink).toHaveAttribute('title', "View in Workshop");
    expect(screen.queryByRole('button', { name: /Applause|Share|Favorite|Install/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close details' }));
    expect(postEmbedClose).toHaveBeenCalledOnce();
  });

  it('projects character themes into shared semantic portrait controls', () => {
    render(<WorkshopModalContent asset={asset('character', themedImages)} />);

    const indexSwitch = screen.getByRole('group', { name: 'Switch portrait' });
    expect(within(indexSwitch).getAllByRole('button')).toHaveLength(3);
    expect(screen.getByRole('switch', { name: 'Use female portrait' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Use special portrait' })).toBeInTheDocument();

    fireEvent.click(within(indexSwitch).getByRole('button', { name: 'portrait 3' }));
    expect(screen.getByRole('img', { name: '婚服立绘' })).toHaveAttribute(
      'src',
      'https://assets.example/wedding.webp',
    );

    fireEvent.click(screen.getByRole('switch', { name: 'Use female portrait' }));
    expect(screen.getByRole('img', { name: '女版立绘' })).toHaveAttribute(
      'src',
      'https://assets.example/female.webp',
    );

    fireEvent.click(screen.getByRole('switch', { name: 'Use female portrait' }));
    expect(screen.getByRole('img', { name: '默认立绘' })).toHaveAttribute(
      'src',
      'https://assets.example/default.webp',
    );

    fireEvent.click(screen.getByRole('switch', { name: 'Use special portrait' }));
    expect(screen.getByRole('img', { name: '特殊立绘' })).toHaveAttribute(
      'src',
      'https://assets.example/special.webp',
    );
    expect(screen.queryByRole('button', { name: "Previous image" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Next image" })).not.toBeInTheDocument();
  });

  it('draws a worldbook entry in the shared Lore layout with index-only image controls', () => {
    render(<WorkshopModalContent asset={asset('worldbook', themedImages)} />);

    const dialog = screen.getByRole('dialog', { name: '云海访客' });
    expect(dialog).toHaveClass('c-lore');
    expect(screen.getByText("Worldbook")).toHaveClass('c-lore__badge');
    expect(screen.queryByRole('link', { name: /View in Workshop/ })).not.toBeInTheDocument();
    const indexSwitch = screen.getByRole('group', { name: 'Switch image' });
    expect(within(indexSwitch).getAllByRole('button')).toHaveLength(5);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Previous image" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Next image" })).not.toBeInTheDocument();

    fireEvent.click(within(indexSwitch).getByRole('button', { name: "image 5" }));
    expect(screen.getByRole('img', { name: '特殊立绘' })).toHaveAttribute(
      'src',
      'https://assets.example/special.webp',
    );
  });

  it('opens the body with the Lore read toggle and keeps it for closing', async () => {
    useMobileViewport();
    render(<WorkshopModalContent asset={asset('worldbook', themedImages)} />);

    const dialog = screen.getByRole('dialog', { name: '云海访客' });
    const toggle = screen.getByRole('button', { name: 'Read entry' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: /^(Read content|Expand entry)$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '来自 Workshop 的正文' }))
      .not.toBeInTheDocument();

    toggle.focus();
    fireEvent.click(toggle);

    expect(dialog).toHaveClass('is-collapsed');
    expect(toggle).toHaveAccessibleName('Hide entry');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveFocus();
    expect(await screen.findByRole('heading', { name: '来自 Workshop 的正文' }))
      .toBeInTheDocument();
  });

  it('falls back to a plain reading surface when the entry has no images', async () => {
    const documentWithoutImages = {
      ...createWorkshopModalTestDocument(),
      images: [],
    };
    render(
      <WorkshopModalContent
        asset={workshopModalAssetCodecV4.encode({
          type: 'workshop',
          packageId: workshopModalTestIds.packageId,
          version: workshopModalTestIds.version,
          entryId: workshopModalTestIds.entryId,
          entryType: 'worldbook',
          document: documentWithoutImages,
        })}
      />,
    );

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: '来自 Workshop 的正文' })).toBeInTheDocument();
  });
});
