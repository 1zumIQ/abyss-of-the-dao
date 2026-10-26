// Wiki jsdom tests share the feature DOM setup. The shared config setup cannot
// install it globally because the Scripts applause widget element relies on
// IntersectionObserver being undefined (falling back to immediate prewarm) or
// firing (prewarm on intersect).
import '@daoyuan/config/testing/dom-feature-setup';
