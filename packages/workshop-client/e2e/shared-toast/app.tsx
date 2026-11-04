import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Undo2 } from 'lucide-react';

import { selectMessage } from '@daoyuan/i18n/core';
import { LocaleProvider, LocalizedMessage, useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@daoyuan/ui/dialog';
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from '@daoyuan/ui/drawer';
import { ToastProvider, useToast, type ToastTone } from '@daoyuan/ui/toast';

import { RefreshActionButton } from '@daoyuan/ui/refresh-action-button';
import { CopyErrorButton } from '@daoyuan/workshop-client/shell/CopyErrorButton';
import { messages } from './messages';

const directoryFailure = {
  failureId: '6bff2d41-52c7-4ef8-b604-ff6c8168d75d',
  code: 'DIRECTORY_UNAVAILABLE',
  operation: 'read_public_directory',
  stage: 'directory-response',
  providerStatus: 503,
  reason: 'connection_failed',
};

function DirectoryToastActions() {
  const t = useTranslations(messages);
  const { showToast } = useToast();
  return <>
    <RefreshActionButton label={t('retryDirectory')} size="icon-sm" variant="outline" onClick={() => {
      showToast({ id: 'directory', message: <LocalizedMessage message={selectMessage(messages, 'directoryRestored')} />, tone: 'success' });
    }} />
    <CopyErrorButton failure={directoryFailure} />
  </>;
}

function ToastFixture() {
  const t = useTranslations(messages);
  const { locale, setLocale } = useLocale();
  const { showToast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);

  useEffect(() => { document.title = t('heading'); }, [t]);

  function showNotificationDismissal() {
    const toastId = showToast({
      message: <LocalizedMessage message={selectMessage(messages, 'dismissed')} />,
      duration: 5_000,
      action: {
        label: <><Undo2 aria-hidden="true" /><LocalizedMessage message={selectMessage(messages, 'undo')} /></>,
        onClick: () => {
          showToast({ id: toastId, message: <LocalizedMessage message={selectMessage(messages, 'restored')} />, tone: 'success' });
        },
      },
    });
  }

  function showTone(tone: ToastTone) {
    showToast({
      id: tone,
      message: <LocalizedMessage message={selectMessage(messages, tone)} />,
      description: <LocalizedMessage message={selectMessage(messages, 'changes')} />,
      tone,
      persistent: true,
    });
  }

  function showDirectoryFailure() {
    showToast({
      id: 'directory',
      message: <LocalizedMessage message={selectMessage(messages, 'directoryFailed')} />,
      description: new URLSearchParams(window.location.search).has('long-description')
        ? <>
            {Array.from({ length: 160 }, (_, index) => <p key={index}>Extension {index + 1}: Character and worldbook content could not be added to the preview.</p>)}
            <p>End of extension list.</p>
          </>
        : <LocalizedMessage message={selectMessage(messages, 'directoryDescription')} />,
      tone: 'error',
      persistent: true,
      actions: <DirectoryToastActions />,
    });
  }

  return (
    <main style={{ padding: 'clamp(1.5rem, 5vw, 4rem)', maxWidth: '48rem' }}>
      <h1 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '0.75rem' }}>{t('heading')}</h1>
      <p style={{ color: 'var(--muted-foreground)', marginBottom: '1.5rem' }}>{t('lead')}</p>
      <div role="group" aria-label={t('language')} style={{ display: 'flex', gap: '0.75rem', marginBottom: '1rem' }}>
        <Button variant="outline" aria-pressed={locale === 'en'} onClick={() => setLocale('en')}>{t('english')}</Button>
        <Button variant="outline" aria-pressed={locale === 'zh'} onClick={() => setLocale('zh')}>{t('chinese')}</Button>
      </div>
      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
        <Button variant="outline" onClick={showDirectoryFailure}>{t('showDirectory')}</Button>
        <Button variant="outline" onClick={showNotificationDismissal}>{t('showDismissal')}</Button>
        {(['info', 'success', 'warning', 'error'] as const).map((tone) => (
          <Button key={tone} variant="outline" onClick={() => showTone(tone)}>{t(`show_${tone}`)}</Button>
        ))}
        <Button variant="outline" onClick={() => { showTone('info'); showTone('success'); showTone('warning'); }}>{t('showStack')}</Button>
      </div>
      <Button variant="ghost" style={{ marginTop: '1.5rem' }}>{t('outside')}</Button>
      {/* Modal layers that raise toasts while they stay open. */}
      <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem' }}>
        <Button variant="outline" onClick={() => setDialogOpen(true)}>{t('openDialog')}</Button>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>{t('dialogTitle')}</DialogTitle>
            <Button variant="outline" onClick={showNotificationDismissal}>{t('showDismissal')}</Button>
          </DialogContent>
        </Dialog>
        <Drawer direction="bottom">
          <DrawerTrigger asChild><Button variant="outline">{t('openDrawer')}</Button></DrawerTrigger>
          <DrawerContent aria-describedby={undefined}>
            <DrawerTitle>{t('drawerTitle')}</DrawerTitle>
            <Button variant="outline" onClick={showDirectoryFailure}>{t('showDirectory')}</Button>
          </DrawerContent>
        </Drawer>
      </div>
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
