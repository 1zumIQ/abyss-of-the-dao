/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ReleaseImageGallery } from './ReleaseImageGallery';

const images = [
  {
    url: 'https://workshop-content.example/a.webp',
    label: '封面',
    width: 640,
    height: 960,
  },
  {
    url: 'https://workshop-content.example/b.webp',
    label: '插图',
    width: 800,
    height: 600,
  },
  {
    url: 'https://workshop-content.example/c.webp',
    label: '封底',
    width: 640,
    height: 960,
  },
] as const;

describe('ReleaseImageGallery', () => {
  it('opens the lightbox from a thumbnail and browses with buttons', () => {
    render(<ReleaseImageGallery images={[...images]} />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '插图' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAccessibleName('插图');
    expect(screen.getByText('800 × 600')).toBeInTheDocument();
    expect(screen.getByText('2 / 3')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '下一张图片' }));
    expect(screen.getByRole('dialog')).toHaveAccessibleName('封底');
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '下一张图片' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '上一张图片' }));
    expect(screen.getByRole('dialog')).toHaveAccessibleName('插图');
    expect(screen.getByText('2 / 3')).toBeInTheDocument();
  });

  it('switches images with the arrow keys and closes with Escape', () => {
    render(<ReleaseImageGallery images={[...images]} />);

    fireEvent.click(screen.getByRole('button', { name: '封面' }));
    const dialog = screen.getByRole('dialog');
    expect(screen.getByRole('button', { name: '上一张图片' })).toBeDisabled();

    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    expect(screen.getByRole('dialog')).toHaveAccessibleName('插图');

    fireEvent.keyDown(dialog, { key: 'ArrowLeft' });
    expect(screen.getByRole('dialog')).toHaveAccessibleName('封面');

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps lightbox navigation off while a neighbouring slot is not loaded', () => {
    // 全集三个槽位,中间槽位尚未读取:灯箱不能跨过未就绪的槽位导航。
    render(<ReleaseImageGallery images={[images[0], null, images[2]]} />);

    expect(screen.getByRole('button', { name: '封面' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '插图' }))
      .not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '封面' }));
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    // 相邻槽位未就绪,不能向前导航。
    expect(screen.getByRole('button', { name: '下一张图片' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '关闭图片预览' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '封底' }));
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上一张图片' })).toBeDisabled();
  });

  it('omits browsing controls for a single image', () => {
    render(<ReleaseImageGallery images={[images[0]]} />);

    fireEvent.click(screen.getByRole('button', { name: '封面' }));
    expect(screen.getByRole('dialog')).toHaveAccessibleName('封面');
    expect(screen.queryByRole('button', { name: '下一张图片' }))
      .not.toBeInTheDocument();
  });
});
