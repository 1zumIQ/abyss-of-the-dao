'use client';

import * as Effect from 'effect/Effect';
import { useState } from 'react';

import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { fork } from '@daoyuan/effect-kit/run';
import { importClientModule } from '@daoyuan/monitoring/client-module';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

const accountSettingsDialogModule = importClientModule(
  'account_settings',
  () => import('./WorkshopAccountSettingsDialog'),
);

type AccountSettingsDialog = Effect.Success<typeof accountSettingsDialogModule>['WorkshopAccountSettingsDialog'];

/** Fetches the dialog when a pointer or focus reaches its button. */
export function preloadAccountSettingsDialog(): void {
  // Opening the dialog imports it again and handles the failure.
  fork(Effect.ignore(accountSettingsDialogModule));
}

/**
 * The account dialog, loaded when it first opens. `onUnavailable` must end the opening, because a
 * download can be waiting for the sign-in the dialog offers.
 */
export function useAccountSettingsDialog(opening: boolean, onUnavailable: () => void): AccountSettingsDialog | null {
  const [dialog, setDialog] = useState<AccountSettingsDialog | null>(null);
  useScopedEffect(() => (!opening || dialog !== null ? undefined : accountSettingsDialogModule.pipe(
    Effect.map((module) => { setDialog(() => module.WorkshopAccountSettingsDialog); }),
    Effect.catch((error) => Effect.sync(() => {
      reportWorkshopClientFailure(error, { subsystem: 'identity', operation: 'load_account_settings', retryable: true });
      onUnavailable();
    })),
  )), [opening, dialog, onUnavailable]);
  return dialog;
}
