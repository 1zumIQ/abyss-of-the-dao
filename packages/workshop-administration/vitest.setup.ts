// Administration views render next/link, which needs an IntersectionObserver that never
// reports visibility so links stop flipping visibility via idle-callback state
// updates outside act.
import { installNeverFiringIntersectionObserver } from '@daoyuan/config/testing/intersection-observer';

if (typeof window !== 'undefined') {
  installNeverFiringIntersectionObserver();
}
