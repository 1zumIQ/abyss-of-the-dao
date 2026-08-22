'use client';

import { useState } from 'react';

import { ImageLightbox, type LightboxImage } from './ImageLightbox';

export type ReleaseGalleryImage = LightboxImage;

export interface ReleaseImageGalleryProps {
  images: readonly ReleaseGalleryImage[];
}

/** 缩略图网格: 等比裁切,点开进入灯箱浏览。 */
export function ReleaseImageGallery({ images }: ReleaseImageGalleryProps) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  return (
    <>
      <ul className="c-pub-gallery">
        {images.map((image, index) => (
          <li className="c-pub-gallery__item" key={`${image.url}-${index}`}>
            <button
              className="c-pub-gallery__thumb"
              type="button"
              onClick={() => setSelectedIndex(index)}
            >
              {/* 不可变 CDN URL,plain img 即可; 可访问名由 label 浮层提供。 */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image.url} alt="" loading="lazy" decoding="async" />
              <span className="c-pub-gallery__label">{image.label}</span>
            </button>
          </li>
        ))}
      </ul>
      <ImageLightbox
        images={images}
        index={selectedIndex}
        onClose={() => setSelectedIndex(null)}
        onNavigate={setSelectedIndex}
      />
    </>
  );
}
