import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { ImageLightbox } from '@daoyuan/release-presentation/ui/client/ImageLightbox';

const parameters = new URLSearchParams(window.location.search);
const { width, height } = parameters.has('large-image')
  ? { width: 1200, height: 1800 }
  : { width: 640, height: 480 };
const images = [
  ...['coral', 'teal', 'gold'].map((color, index) => ({
    label: `Image ${index + 1}`,
    url: parameters.has('delayed-image') && index === 2
      ? '/motion-third.svg'
      : `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${color}"/></svg>`)}`,
    width,
    height,
  })),
  null,
];

function LightboxFixture() {
  const [index, setIndex] = useState<number | null>(null);
  return <>
    <button type="button" onClick={() => setIndex(0)}>Open images</button>
    <ImageLightbox images={images} index={index} onNavigate={setIndex} onClose={() => setIndex(null)} />
  </>;
}

createRoot(document.getElementById('root')!).render(<LightboxFixture />);
