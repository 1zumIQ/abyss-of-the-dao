import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

vi.mock('@/assets/icon-192.png', () => ({
  default: {
    src: 'data:image/png;base64,test',
    width: 192,
    height: 192,
  },
}));

if (!HTMLElement.prototype.hasPointerCapture) {
  HTMLElement.prototype.hasPointerCapture = () => false;
}

if (!HTMLElement.prototype.setPointerCapture) {
  HTMLElement.prototype.setPointerCapture = () => undefined;
}

if (!HTMLElement.prototype.releasePointerCapture) {
  HTMLElement.prototype.releasePointerCapture = () => undefined;
}

if (!HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = () => undefined;
}

if (!Element.prototype.scrollTo) {
  Element.prototype.scrollTo = () => undefined;
}
