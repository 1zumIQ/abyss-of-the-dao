'use client';

import * as Effect from 'effect/Effect';
import { useState } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { useTranslations } from '@daoyuan/i18n/react';
import { reportWikiClientFailure } from '@daoyuan/wiki-observability/client';
import { logoutMessages } from './messages';
import { useAuth } from '@daoyuan/auth/wiki/client';
import styles from './logout-control.module.css';

type LogoutState = 'idle' | 'pending' | 'success' | 'error';

export function LogoutControl() {
  const t = useTranslations(logoutMessages);
  const { logout } = useAuth();
  const [state, setState] = useState<LogoutState>('idle');

  function handleLogout(): Promise<void> {
    setState('pending');
    return runPromise(portStep(() => logout()).pipe(
      Effect.match({
        onSuccess: (cleared) => setState(cleared ? 'success' : 'error'),
        // A refused sign-out resolves to false, so a rejection is unexpected.
        onFailure: (error) => {
          setState('error');
          reportWikiClientFailure(error, { operation: 'auth_logout' });
        },
      }),
    ));
  }

  const label = state === 'pending'
    ? t('signingOut')
    : state === 'success'
      ? t('sessionCleared')
      : state === 'error'
        ? t('signOutFailed')
        : t('signOut');

  return (
    <main className={styles.root}>
      <button
        className={styles.button}
        data-state={state}
        type="button"
        disabled={state === 'pending' || state === 'success'}
        onClick={() => {
          void handleLogout();
        }}
      >
        {label}
      </button>
    </main>
  );
}
