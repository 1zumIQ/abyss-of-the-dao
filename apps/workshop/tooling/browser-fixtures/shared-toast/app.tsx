import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { LocaleProvider } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { ToastProvider, useToast, type ToastTone } from '@daoyuan/ui/toast';

import { RefreshActionButton } from '@/modules/shell/ui/RefreshActionButton';
import { WorkshopCopyErrorButton } from '@/modules/shell/ui/WorkshopCopyErrorButton';

const directoryFailure = {
  failureId: '6bff2d41-52c7-4ef8-b604-ff6c8168d75d',
  code: 'DIRECTORY_UNAVAILABLE',
  operation: 'read_public_directory',
  stage: 'directory-response',
  providerStatus: 503,
  reason: 'connection_failed',
};

function ToastFixture() {
  const { showToast } = useToast();
  const [retryCount, setRetryCount] = useState(0);

  function showTone(tone: ToastTone) {
    showToast({
      id: tone,
      message: `${tone[0]!.toUpperCase()}${tone.slice(1)} notification`,
      description: 'Your changes are available in Workshop.',
      tone,
      persistent: true,
    });
  }

  function showDirectoryFailure() {
    showToast({
      id: 'directory',
      message: 'Directory connection failed',
      description: 'Check your connection and try again. Installation adjustments paused.',
      tone: 'error',
      persistent: true,
      actions: (
        <>
          <RefreshActionButton label="Retry public directory" size="icon-sm" variant="outline" onClick={() => setRetryCount((count) => count + 1)} />
          <WorkshopCopyErrorButton failure={directoryFailure} />
        </>
      ),
    });
  }

  return (
    <main style={{ padding: 'clamp(1.5rem, 5vw, 4rem)', maxWidth: '48rem' }}>
      <h1 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '0.75rem' }}>Shared toast preview</h1>
      <p style={{ color: 'var(--muted-foreground)', marginBottom: '1.5rem' }}>
        Workshop notifications use the shared toast provider and application styles.
      </p>
      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
        <Button variant="outline" onClick={showDirectoryFailure}>Show directory failure</Button>
        {(['info', 'success', 'warning', 'error'] as const).map((tone) => (
          <Button key={tone} variant="outline" onClick={() => showTone(tone)}>Show {tone}</Button>
        ))}
        <Button variant="outline" onClick={() => { showTone('info'); showTone('success'); showTone('warning'); }}>Show stack</Button>
      </div>
      <p role="status" style={{ marginTop: '1.5rem', color: 'var(--muted-foreground)' }}>Directory retries: {retryCount}</p>
      <Button variant="ghost" style={{ marginTop: '1.5rem' }}>Focus outside notifications</Button>
    </main>
  );
}

document.documentElement.dataset.theme = new URLSearchParams(window.location.search).get('theme') === 'light' ? 'light' : 'dark';

createRoot(document.getElementById('root')!).render(
  <LocaleProvider initialLocale="en">
    <ToastProvider>
      <ToastFixture />
    </ToastProvider>
  </LocaleProvider>,
);
