'use client';
import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { useId } from 'react';

import { useUserPreferences } from '@/modules/catalog/preferences/client';
import { SettingsToggleRow } from '@daoyuan/ui/account-settings-dialog';

const IMAGE_SETTINGS = [
  {
    key: 'nai',
    label: 'naiImages',
    description: 'naiImagesDescription',
  },
  {
    key: 'real',
    label: 'photographicImages',
    description: 'photographicImagesDescription',
  },
] as const;

export function ImageSettingsSection() {
  const t = useTranslations(messages);
  const titleId = useId();
  const { imagePreferences, setImagePreference } = useUserPreferences();

  return (
    <div aria-labelledby={titleId}>
      <div className="c-settings-dialog__section-heading">
        <div className="c-settings-dialog__section-title">
          <p className="c-settings-dialog__eyebrow">{t('displayPreferences')}</p>
          <div className="c-settings-dialog__section-title-row">
            <h2 id={titleId}>{t('imageSettings')}</h2>
          </div>
        </div>
      </div>
      {IMAGE_SETTINGS.map((setting) => (
        <SettingsToggleRow
          key={setting.key}
          label={t(setting.label)}
          description={t(setting.description)}
          checked={imagePreferences[setting.key]}
          onCheckedChange={(enabled) => setImagePreference(setting.key, enabled)}
        />
      ))}
    </div>
  );
}
