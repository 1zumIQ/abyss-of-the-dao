'use client';

import { useState } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { logoutMessages } from './messages';
import { useAuth } from '@/modules/auth/client/AuthProvider';
import styles from './logout-control.module.css';

type LogoutState = 'idle' | 'pending' | 'success' | 'error';

export function LogoutControl() {
  const t = useTranslations(logoutMessages);
  const { logout } = useAuth();
  const [state, setState] = useState<LogoutState>('idle');

  async function handleLogout(): Promise<void> {
    setState('pending');
    try {
      setState(await logout() ? 'success' : 'error');
    } catch {
      setState('error');
    }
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
