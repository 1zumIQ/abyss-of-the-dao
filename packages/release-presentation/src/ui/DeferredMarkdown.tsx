'use client';

import { Suspense, type ComponentProps } from 'react';
import { lazyWithFallback } from '@daoyuan/ui/lazy-with-fallback';

// Keep the escaped source readable while the renderer loads or if its chunk is unavailable.
function PlainText({ source }: { source: string }) {
  return <pre className="c-pub-content__source">{source}</pre>;
}

const Readme = lazyWithFallback(() => import('./SafeReadme'), (module) => module.SafeReadme, () => PlainText);
const Markdown = lazyWithFallback(() => import('./SafeMarkdown'), (module) => module.SafeMarkdown, () => PlainText);

export function DeferredReadme(props: ComponentProps<typeof Readme>) {
  return <Suspense fallback={<PlainText source={props.source} />}><Readme {...props} /></Suspense>;
}

export function DeferredMarkdown(props: ComponentProps<typeof Markdown>) {
  return <Suspense fallback={<PlainText source={props.source} />}><Markdown {...props} /></Suspense>;
}
