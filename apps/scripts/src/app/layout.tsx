import type { Metadata } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

export const metadata: Metadata = {
  title: 'DaoYuan Scripts',
  robots: { index: false, follow: false },
};

export default function ScriptsRootLayout({ children }: { children: ReactNode }) {
  return runPromise(portStep(() => connection()).pipe(Effect.as(
    <html lang="en">
      <body>{children}</body>
    </html>,
  )));
}
