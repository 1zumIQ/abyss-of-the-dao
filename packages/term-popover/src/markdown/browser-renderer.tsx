'use client';

import { Suspense, useState, type ComponentProps, type ComponentType, type ReactNode } from 'react';
import { lazyWithFallback } from '@daoyuan/ui/lazy-with-fallback';
import { loadedMarkdownRenderer, loadMarkdownRenderer, type MarkdownRenderer } from './renderer-loader';

type BodyProps = ComponentProps<MarkdownRenderer['BrowserMarkdownBody']>;

function UnmarkedBody({ source }: BodyProps) {
  return <pre>{source.value}</pre>;
}

const LazyBody = lazyWithFallback(loadMarkdownRenderer, (renderer) => renderer.BrowserMarkdownBody, () => UnmarkedBody);

/**
 * A body drawn in the browser, for what its page could not render ahead. A
 * loaded renderer draws at once, so a preloaded body never shows `pending`.
 */
export function BrowserRenderedBody({ pending, ...props }: BodyProps & { pending: ReactNode }) {
  const [Body] = useState<ComponentType<BodyProps>>(() => loadedMarkdownRenderer()?.BrowserMarkdownBody ?? LazyBody);
  return <Suspense fallback={pending}><Body {...props} /></Suspense>;
}
