import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { ImageLightbox } from '@daoyuan/registry/ui/client/ImageLightbox';

const parameters = new URLSearchParams(window.location.search);
const images = [
  ...['coral', 'teal', 'gold'].map((color, index) => ({
    label: `Image ${index + 1}`,
    url: parameters.has('delayed-image') && index === 2
      ? '/motion-third.svg'
      : `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="${color}"/></svg>`)}`,
    width: 640,
    height: 480,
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
