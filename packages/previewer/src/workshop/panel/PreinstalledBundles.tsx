'use client';

import { DAOYUAN_CORE_ID, injectionId } from '@daoyuan/content/workshop-identity';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { Button } from '@daoyuan/ui/button';
import { Dialog } from '@daoyuan/ui/dialog';
import {
  WorkshopModalContent, WorkshopModalDescription, WorkshopModalTitle, WorkshopOverlayBody, WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';
import { useState } from 'react';

import styles from './workshop-preview-panel.module.css';

type BundleControls = NonNullable<NonNullable<WorkshopPreviewContextValue['state']['card']>['bundleControls']>;

export function PreinstalledBundles({ controls, actions, disabled }: Readonly<{
  controls: BundleControls;
  actions: WorkshopPreviewContextValue['actions'];
  disabled: boolean;
}>) {
  const [open, setOpen] = useState(false);
  const t = useTranslations(configurationWorkbenchMessages);
  const panelT = useTranslations(localPreviewMessages);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button aria-haspopup="dialog" onClick={() => setOpen(true)} size="sm" type="button" variant="outline">
        {t('bundle.title')}
      </Button>
      <WorkshopModalContent>
        <WorkshopOverlayHeader>
          <WorkshopModalTitle>{t('bundle.title')}</WorkshopModalTitle>
          <WorkshopModalDescription>{t('bundle.help')}</WorkshopModalDescription>
        </WorkshopOverlayHeader>
        <WorkshopOverlayBody>
          {controls.bundles.map(({ packageId, displayName, installed, entries }) => {
            const bundleName = displayName ?? panelT('injection.name');
            return (
            <fieldset className={styles.bundle} key={packageId}>
              <legend>
                <label>
                  <input
                    aria-label={t('bundle.install', { name: bundleName })}
                    checked={installed}
                    disabled={disabled}
                    onChange={() => void actions.setPackageIntent(packageId, { operation: installed ? 'remove' : 'add-unlocked' })}
                    role="switch"
                    type="checkbox"
                  />
                  {bundleName}
                </label>
              </legend>
              <div className={styles.bundleEntries}>
                {packageId === injectionId ? entries.map(({ entryId, name }) =>
                  <span key={entryId}>{name}</span>) : entries.map(({ entryId, enabled, editable, name }) => (
                  <label key={entryId}>
                    <input
                      checked={installed && enabled === true}
                      disabled={disabled || !installed || !editable || enabled === null}
                      onChange={() => void actions.applyDirectSwitch({
                        kind: 'set-entry-enabled', owner: { kind: 'core', id: DAOYUAN_CORE_ID }, entryId, enabled: !enabled,
                      })}
                      role="switch"
                      type="checkbox"
                    />
                    {name}
                  </label>
                ))}
              </div>
            </fieldset>
            );
          })}
        </WorkshopOverlayBody>
      </WorkshopModalContent>
    </Dialog>
  );
}
