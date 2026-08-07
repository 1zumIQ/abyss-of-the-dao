'use client';

import { useState } from 'react';
import { useAuth } from '@/modules/auth/client/AuthProvider';
import styles from './logout-control.module.css';

type LogoutState = 'idle' | 'pending' | 'success' | 'error';

export function LogoutControl() {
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
    ? '正在退出…'
    : state === 'success'
      ? '已清除登录 Cookie'
      : state === 'error'
        ? '退出失败，点击重试'
        : '清除登录 Cookie / 退出';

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
