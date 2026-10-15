// Node tests use the configured Node runtime's native web APIs. Only jsdom
// needs the DOM matchers, React cleanup and cross-realm API normalization.
if (typeof window !== 'undefined') {
  await import('./setup/dom');
}

export {};
