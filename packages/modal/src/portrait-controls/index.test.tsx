import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';

import { ModalFrame } from '@daoyuan/modal/frame';
import {
  ModalMedia,
  type ModalMediaGroup,
  type ModalMediaRenderRequest,
} from '@daoyuan/modal/media';

import {
  ModalPortraitControls,
  modalImageThemeLabel,
  projectCharacterModalImageGroups,
  projectDefaultModalImageGroups,
} from './index';

type TestImage = Readonly<{
  url: string;
  label: string;
  theme: string;
}>;

function image(label: string, theme: string): TestImage {
  return {
    url: `https://assets.example/${label}.webp`,
    label,
    theme,
  };
}

const characterImages = [
  image('默认立绘', 'default'),
  image('NAI 立绘', 'nai'),
  image('婚服立绘', 'wedding'),
  image('自定义立绘', 'custom'),
  image('女版立绘', 'female'),
  image('特殊立绘', 'special'),
] as const;

function renderImage(request: ModalMediaRenderRequest<TestImage>) {
  return (
    <img
      src={request.image.url}
      alt={request.alt}
      className={request.className}
      style={request.style}
      draggable={request.draggable}
      onLoad={() => {
        request.onPresentationReady();
        request.onLoad();
      }}
      onError={request.onError}
    />
  );
}

const clock = installEffectTestClock();

/**
 * Animation frames the test runs by hand: jsdom paints no frames of its own
 * that a test could wait for deterministically.
 */
function installFrames() {
  let queued = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    const id = nextId++;
    queued.set(id, callback);
    return id;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => { queued.delete(id); });
  return {
    /** Paints one frame: runs the callbacks queued before it. */
    paint() {
      const due = queued;
      queued = new Map();
      act(() => { for (const callback of due.values()) callback(0); });
    },
  };
}

function renderPortraitMedia(
  groups: readonly ModalMediaGroup<TestImage>[],
  isMobileViewport = false,
) {
  return render(
    <ModalFrame ariaLabel="共享图片控件" onRequestClose={vi.fn()}>
      <ModalMedia
        label="共享图片控件"
        groups={groups}
        renderImage={renderImage}
        fallback={<span role="img" aria-label="图片不可用" />}
        renderControls={(controls) => (
          <ModalPortraitControls
            controls={controls}
            isMobileViewport={isMobileViewport}
            renderPreviewImage={({ image: previewImage, defer }) => defer ? null : (
              <span
                role="img"
                aria-label={`${previewImage.label}预览缩略图`}
              />
            )}
          />
        )}
      />
    </ModalFrame>,
    { wrapper: clock.Provider },
  );
}

describe('modal image group projection', () => {
  it('maps only exact female and special themes away from the male group', () => {
    const groups = projectCharacterModalImageGroups(characterImages);

    expect(groups.map((group) => ({
      id: group.id,
      images: group.images.map((candidate) => candidate.label),
    }))).toEqual([
      {
        id: 'male',
        images: ['默认立绘', 'NAI 立绘', '婚服立绘', '自定义立绘'],
      },
      { id: 'female', images: ['女版立绘'] },
      { id: 'special', images: ['特殊立绘'] },
    ]);
    expect(projectCharacterModalImageGroups(characterImages.slice(0, 4)).map((group) => group.id))
      .toEqual(['male']);
  });

  it('shows an open theme as its author wrote it and leaves the variant themes to their groups', () => {
    const themed = [...characterImages.slice(0, 4), image('战斗立绘', '战斗')];
    expect(themed.map(modalImageThemeLabel)).toEqual([undefined, 'nai', 'wedding', 'custom', '战斗']);
    expect([image('女', 'female'), image('特', 'special')].map(modalImageThemeLabel)).toEqual([undefined, undefined]);

    renderPortraitMedia(projectCharacterModalImageGroups(themed));
    const buttons = within(screen.getByRole('group', { name: 'Switch portrait' })).getAllByRole('button');
    expect(buttons.map((button) => button.getAttribute('title'))).toEqual([
      'portrait 1',
      'portrait 2 · nai',
      'portrait 3 · wedding',
      'portrait 4 · custom',
      'portrait 5 · 战斗',
    ]);
    // The accessible name stays the stable ordinal.
    expect(buttons[4]).toHaveAccessibleName('portrait 5');
  });

  it('preserves every image in source order in one default-only group', () => {
    const groups = projectDefaultModalImageGroups(characterImages);

    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ id: 'default' });
    expect(groups[0]?.images).toEqual(characterImages);
  });
});

describe('ModalPortraitControls', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('selects indices and resets to the first image across male, female, and special variants', () => {
    renderPortraitMedia(projectCharacterModalImageGroups(characterImages));

    const indexSwitch = screen.getByRole('group', { name: 'Switch portrait' });
    expect(within(indexSwitch).getAllByRole('button')).toHaveLength(4);

    fireEvent.click(within(indexSwitch).getByRole('button', { name: 'portrait 3' }));
    expect(screen.getByRole('img', { name: '婚服立绘' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: 'Use female portrait' }));
    expect(screen.getByRole('img', { name: '女版立绘' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Use female portrait' })).toBeChecked();
    expect(screen.queryByRole('group', { name: 'Switch portrait' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: 'Use female portrait' }));
    expect(screen.getByRole('img', { name: '默认立绘' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: 'Use special portrait' }));
    expect(screen.getByRole('img', { name: '特殊立绘' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Use special portrait' })).toBeChecked();

    fireEvent.click(screen.getByRole('switch', { name: 'Use special portrait' }));
    expect(screen.getByRole('img', { name: '默认立绘' })).toBeInTheDocument();
  });

  it('shows the tapped preview first and keeps the strip loaded on later selections', async () => {
    const frames = installFrames();
    renderPortraitMedia(projectCharacterModalImageGroups(characterImages), true);

    fireEvent.click(screen.getByRole('button', { name: 'portrait 2' }));
    expect(screen.getByRole('img', { name: 'NAI 立绘' })).toBeInTheDocument();
    expect(screen.queryByLabelText('NAI 立绘预览缩略图')).not.toBeInTheDocument();

    frames.paint();
    expect(screen.queryByLabelText('NAI 立绘预览缩略图')).not.toBeInTheDocument();
    frames.paint();

    expect(screen.getByLabelText('NAI 立绘预览缩略图')).toBeVisible();
    expect(screen.queryByLabelText('婚服立绘预览缩略图')).not.toBeInTheDocument();

    fireEvent.load(screen.getByRole('img', { name: 'NAI 立绘' }));
    await clock.advance(1_000);
    expect(screen.getByLabelText('婚服立绘预览缩略图')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'portrait 1' }));
    frames.paint();
    frames.paint();
    expect(screen.getByLabelText('婚服立绘预览缩略图')).toBeVisible();
  });

  it('omits absent variants and meaningless single/default-only controls', () => {
    const { unmount } = renderPortraitMedia(
      projectCharacterModalImageGroups(characterImages.slice(0, 2)),
    );

    expect(screen.getByRole('group', { name: 'Switch portrait' })).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();

    unmount();
    const alternateOnly = renderPortraitMedia(
      projectCharacterModalImageGroups(characterImages.slice(4)),
    );

    expect(screen.queryByRole('switch', { name: 'Use female portrait' })).not.toBeInTheDocument();
    const specialSwitch = screen.getByRole('switch', { name: 'Use special portrait' });
    fireEvent.click(specialSwitch);
    expect(screen.getByRole('img', { name: '特殊立绘' })).toBeInTheDocument();
    fireEvent.click(specialSwitch);
    expect(screen.getByRole('img', { name: '女版立绘' })).toBeInTheDocument();

    alternateOnly.unmount();
    const singleCharacter = renderPortraitMedia(
      projectCharacterModalImageGroups(characterImages.slice(0, 1)),
    );

    expect(screen.queryByRole('group', { name: 'Switch portrait' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();

    singleCharacter.unmount();
    const defaultOnly = renderPortraitMedia(
      projectDefaultModalImageGroups(characterImages.slice(0, 2)),
    );

    const indexSwitch = screen.getByRole('group', { name: 'Switch image' });
    expect(within(indexSwitch).getAllByRole('button')).toHaveLength(2);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Previous image' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next image' })).not.toBeInTheDocument();

    defaultOnly.unmount();
    renderPortraitMedia(projectDefaultModalImageGroups(characterImages.slice(0, 1)));

    expect(screen.queryByRole('group', { name: 'Switch image' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });
});


it('localizes image group labels while preserving image identities and order', () => {
  const english = projectCharacterModalImageGroups(characterImages, 'en');
  const chinese = projectCharacterModalImageGroups(characterImages, 'zh');
  expect(chinese.map((group) => group.label)).not.toEqual(english.map((group) => group.label));
  expect(chinese.map((group) => group.id)).toEqual(english.map((group) => group.id));
  expect(chinese.map((group) => group.images)).toEqual(english.map((group) => group.images));
  expect(chinese[0]?.images[0]).toBe(characterImages[0]);
});
