import type { ReactNode } from 'react';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { DataScopeBridge } from '@daoyuan/workshop-client/shell/DataScopeBridge';

import { loadPrivateWorkshopSessionKey } from '@/app/workshop/_lib/private-session-key';
import { WORKSHOP_UNLISTED_METADATA } from '@/app/workshop/_lib/workshop-metadata';

export const metadata = WORKSHOP_UNLISTED_METADATA;

export default function WorkshopPrivateLayout({ children }: Readonly<{
  children: ReactNode;
}>) {
  return runPromise(Effect.map(
    portStep(() => loadPrivateWorkshopSessionKey()),
    (initialSessionKey) => (
      <DataScopeBridge initialSessionKey={initialSessionKey}>
        {children}
      </DataScopeBridge>
    ),
  ));
}
