// Workshop jsdom tests render next/link, which needs an IntersectionObserver
// that never reports visibility so links stop flipping visibility via
// idle-callback state updates outside act. The shared config setup cannot
// install this globally because the Scripts applause widget element relies on
// IntersectionObserver being undefined (falling back to immediate prewarm) or
// firing (prewarm on intersect).
import { installNeverFiringIntersectionObserver } from '@daoyuan/config/testing/intersection-observer';

if (typeof window !== 'undefined') {
  installNeverFiringIntersectionObserver();
}
